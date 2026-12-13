import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { verifyWebhookSignature } from "./lib/hmac";
import type { Id } from "./_generated/dataModel";

const http = httpRouter();

/**
 * Signed HTTP GET endpoint called daily by n8n Overdue Reminders workflow.
 * Verifies X-LendLoop-Signature + X-LendLoop-Timestamp over the canonical query string.
 */
http.route({
  path: "/api/n8n/overdue-loans",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const secret = process.env.LENDLOOP_WEBHOOK_SECRET;
    const url = new URL(request.url);
    const canonicalBody = url.pathname + url.search;
    const authCheck = await verifyWebhookSignature(request, canonicalBody, secret);
    if (!authCheck.ok) {
      return new Response(JSON.stringify({ error: authCheck.reason }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }

    const todayIsoDate = new Date().toISOString().slice(0, 10);
    const items = await ctx.runQuery(internal.loans.getOverdueLoansForN8n, {
      todayIsoDate,
    });
    return new Response(JSON.stringify({ todayIsoDate, overdueLoans: items }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }),
});

/**
 * Signed + Idempotent HTTP POST write-back from n8n after sending each overdue reminder.
 */
http.route({
  path: "/api/n8n/reminder-status",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const rawBody = await request.text();
    const secret = process.env.LENDLOOP_WEBHOOK_SECRET;
    const authCheck = await verifyWebhookSignature(request, rawBody, secret);
    if (!authCheck.ok) {
      return new Response(JSON.stringify({ error: authCheck.reason }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }

    let parsed: {
      loanId?: string;
      idempotencyKey?: string;
      summary?: string;
      status?: string;
    };
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      return new Response(JSON.stringify({ error: "Invalid JSON payload" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (!parsed.loanId || !parsed.idempotencyKey) {
      return new Response(JSON.stringify({ error: "loanId and idempotencyKey required" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }

    const res = await ctx.runMutation(internal.loans.recordOverdueReminderIdempotent, {
      loanId: parsed.loanId as Id<"loans">,
      idempotencyKey: parsed.idempotencyKey,
      summary: parsed.summary ?? "Overdue reminder sent via n8n",
      status: parsed.status ?? "sent",
    });

    return new Response(JSON.stringify({ ok: true, ...res }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }),
});

export default http;
