# LendLoop — Neighborhood Tool-Lending Board

> **"Borrow what you need. Lend what you don't."**

A security-first neighborhood tool-lending application built with **Next.js (App Router)**, **TypeScript**, **Clerk**, **Convex**, and self-hosted **n8n** workflows.

---

## Architecture Overview

```text
+--------------------+     Clerk JWT      +------------------------------+
|  Next.js 15 App    | -----------------> |  Convex Backend              |
|  - Public /        |                    |  - Server-side RBAC helpers  |
|  - /dashboard      | <----------------- |  - tools, loans, users, logs |
+--------------------+   Reactive Queries +------------------------------+
                                                |              ^
               Signed POST (X-LendLoop-Signature|              | Signed GET + Idempotent
               + 5-min Replay Window)           v              | POST Write-Back
                                          +------------------------------+
                                          |  Self-Hosted n8n (Docker)    |
                                          |  01_request_notification     |
                                          |  02_overdue_reminders        |
                                          |  03_error_handler            |
                                          +------------------------------+
```

---

## Features Implemented

### Public Page (`/`)
- Displays **LendLoop** and tagline **"Borrow what you need. Lend what you don't."**
- Read-only listing of available tools pulled from Convex (`api.tools.listPublicTools`) returning **strictly `{ _id, name, category }`** — zero owner names, emails, or descriptions.
- **"Sign in to lend or borrow"** CTA powered by Clerk (`SignInButton`).

### Authenticated Workspace (`/dashboard`)
- **All Tools**: Filterable by category, showing availability status, Trusted Lender badges, and borrow date-range requests.
- **My Listings**: List a tool (`name`, `category`, `condition`, `shortDescription`) and delete own listings.
- **My Requests & Incoming Requests**: Approve/decline requests on own tools, mark loans returned (restoring tool availability automatically), and view **recent automation activity** (e.g., `"Reminder sent today"` / `"Reminder sent 2 days ago"`).
- **Admin Console** (`role === "admin"`): View all loans across the community, toggle `Trusted Lender` status, and remove any listing.

---

## Security & Data-Minimization Decisions

1. **Server-Side RBAC in Convex Functions (`convex/lib/auth.ts`)**
   - UI tabs hide admin/owner buttons, **and every Convex query/mutation independently enforces authorization** via `requireCurrentUser`, `assertAdmin`, `assertListingOwnerOrAdmin`, and `assertLenderOrAdmin`.
   - `syncCurrentUser` never accepts a `role` argument from the client; roles live exclusively in Convex database state.
2. **Bidirectional HMAC-SHA256 Webhook Authentication (`convex/lib/hmac.ts`)**
   - Outbound Convex webhooks (`dispatchWebhookEvent`) and inbound n8n requests (`/api/n8n/overdue-loans`, `/api/n8n/reminder-status`) sign `${timestamp}.${rawBody}` using `LENDLOOP_WEBHOOK_SECRET`, verified in constant time (`timingSafeEqualHex`) with a **5-minute replay-attack window**.
3. **Strict PII & Data Minimization**
   - Unauthenticated `listPublicTools` returns only `_id`, `name`, and `category`.
   - Outbound webhook and overdue-loan payloads transmit only `loanId`, `toolName`, `dueDate`, and `recipientFirstName` — never emails, full names, or addresses inside notification queues unless needed by the transport.
4. **Idempotent Write-Backs & Zero Silent Failures**
   - `recordOverdueReminderIdempotent` indexes `automationEvents` by `by_idempotency_key` (`overdue:${loanId}:${YYYY-MM-DD}`) so retries in n8n never create duplicate logs.
   - All n8n HTTP Request nodes configure `retryOnFail: true` (`maxTries: 3`) and wire `settings.errorWorkflow` to `LendLoop — 03 Error Handler` (`n8n/workflows/03_error_handler.json`).
5. **Zero Hardcoded Secrets**
   - Every secret references `process.env` in Convex/Next.js and `$env.*` inside exported n8n JSON files.

---

## Local Setup

### 1. Prerequisites
- Node.js 20+, Docker + Docker Compose, Clerk application (with a `convex` JWT template), and a Convex project (`npx convex dev`).

### 2. Configure Environment
```bash
cp .env.example .env.local
# Populate Clerk keys, CONVEX_SITE_URL, NEXT_PUBLIC_CONVEX_URL, and a 32-byte hex LENDLOOP_WEBHOOK_SECRET
```
Also set `LENDLOOP_WEBHOOK_SECRET`, `N8N_REQUEST_WEBHOOK_URL`, and `CLERK_JWT_ISSUER_DOMAIN` in your Convex deployment dashboard or via `npx convex env set`.

### 3. Run Self-Hosted n8n & Import Workflows
```bash
docker compose --env-file .env.local up -d
```
1. Open `http://localhost:5678`.
2. Import the 3 JSON files from `n8n/workflows/` (`03_error_handler.json`, `01_request_notification.json`, `02_overdue_reminders.json`).
3. Activate all workflows (`LendLoop — 01`, `02`, `03`).

### 4. Run Convex + Next.js
```bash
npm install
npx convex dev
# In a second terminal:
npm run dev
```

---

## What I Would Change for Production

1. **Managed Secrets & Key Rotation:** Move `LENDLOOP_WEBHOOK_SECRET` into AWS Secrets Manager / Doppler with dual-key overlapping verification windows (`kid` header + current/previous secret rotation) so keys rotate with zero downtime.
2. **Scoped Nonce / Replay Cache:** Beyond the 5-minute timestamp window, store seen `(signatureDigest)` hashes with TTL in Convex/Redis to eliminate same-window replay completely.
3. **Observability & Audit Trail:** Stream structured JSON errors and latency metrics to **Datadog / Sentry**, and persist immutable audit logs for admin actions (`deleteTool`, `setTrustedLender`).
4. **Healthcare / Regulated Compliance Readiness:** If adapting this pattern for clinical workflows, isolate PHI out of third-party automation buffers, execute BAAs across Clerk/Convex/n8n hosting (or self-host inside private VPC/ECS), encrypt sensitive fields at rest with envelope encryption, and restrict outbound webhook payloads to opaque resource IDs only.
5. **CI/CD & E2E Authorization Tests:** Run `convex-test` RBAC matrix tests and Playwright E2E checks in GitHub Actions before promoting schema or HTTP action changes.
