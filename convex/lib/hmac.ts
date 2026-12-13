const SIGNATURE_HEADER = "X-LendLoop-Signature";
const TIMESTAMP_HEADER = "X-LendLoop-Timestamp";
const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Constant-time string comparison to prevent HMAC timing side channels. */
function timingSafeEqualHex(a: string, b: string): boolean {
  const normA = a.trim().toLowerCase();
  const normB = b.trim().toLowerCase();
  if (normA.length === 0 || normA.length !== normB.length) {
    return false;
  }
  let mismatch = 0;
  for (let i = 0; i < normA.length; i += 1) {
    mismatch |= normA.charCodeAt(i) ^ normB.charCodeAt(i);
  }
  return mismatch === 0;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  const enc = new TextEncoder();
  return crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
}

/**
 * Compute HMAC-SHA256 hex signature over `${timestamp}.${rawBody}` using Web Crypto
 * (supported in Convex default runtime without Node-only imports).
 */
export async function computeHmacHex(
  secret: string,
  timestamp: string,
  rawBody: string,
): Promise<string> {
  const key = await importHmacKey(secret);
  const enc = new TextEncoder();
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(`${timestamp}.${rawBody}`));
  return toHex(sig);
}

export async function signWebhookPayload(
  secret: string,
  rawBody: string,
  timestampMs: number = Date.now(),
): Promise<{ timestamp: string; signature: string; headers: Record<string, string> }> {
  const timestamp = String(timestampMs);
  const signature = `sha256=${await computeHmacHex(secret, timestamp, rawBody)}`;
  return {
    timestamp,
    signature,
    headers: {
      "Content-Type": "application/json",
      [TIMESTAMP_HEADER]: timestamp,
      [SIGNATURE_HEADER]: signature,
    },
  };
}

export async function verifyWebhookSignature(
  request: Request,
  rawBody: string,
  secret: string | undefined,
): Promise<{ ok: boolean; reason?: string }> {
  if (!secret) {
    return { ok: false, reason: "LENDLOOP_WEBHOOK_SECRET not configured" };
  }
  const timestamp = request.headers.get(TIMESTAMP_HEADER) ?? "";
  const headerSig = request.headers.get(SIGNATURE_HEADER) ?? "";
  if (!timestamp || !headerSig) {
    return { ok: false, reason: "Missing signature or timestamp headers" };
  }
  const tsNum = Number(timestamp);
  if (!Number.isFinite(tsNum) || Math.abs(Date.now() - tsNum) > MAX_CLOCK_SKEW_MS) {
    return { ok: false, reason: "Timestamp outside allowed replay window" };
  }
  const providedHex = headerSig.replace(/^sha256=/i, "");
  const expectedHex = await computeHmacHex(secret, timestamp, rawBody);
  if (!timingSafeEqualHex(providedHex, expectedHex)) {
    return { ok: false, reason: "Invalid HMAC signature" };
  }
  return { ok: true };
}
