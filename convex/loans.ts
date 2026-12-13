import { ConvexError, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import {
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type QueryCtx,
} from "./_generated/server";
import { internal } from "./_generated/api";
import {
  assertAdmin,
  assertLenderOrAdmin,
  assertLoanParticipantOrAdmin,
  requireCurrentUser,
} from "./lib/auth";
import { signWebhookPayload } from "./lib/hmac";

async function enrichLoan(ctx: QueryCtx, loan: Doc<"loans">) {
  const [tool, lender, borrower, events] = await Promise.all([
    ctx.db.get(loan.toolId),
    ctx.db.get(loan.lenderId),
    ctx.db.get(loan.borrowerId),
    ctx.db
      .query("automationEvents")
      .withIndex("by_loan", (q) => q.eq("loanId", loan._id))
      .order("desc")
      .take(3),
  ]);

  return {
    ...loan,
    toolName: tool?.name ?? "Removed tool",
    toolCategory: tool?.category ?? "other",
    lenderName: lender?.displayName ?? "Neighbor",
    lenderTrusted: lender?.isTrustedLender ?? false,
    borrowerName: borrower?.displayName ?? "Neighbor",
    automationEvents: events.map((ev) => ({
      _id: ev._id,
      eventType: ev.eventType,
      status: ev.status,
      summary: ev.summary,
      createdAt: ev.createdAt,
    })),
  };
}

export const requestBorrow = mutation({
  args: {
    toolId: v.id("tools"),
    startDate: v.string(),
    endDate: v.string(),
  },
  handler: async (ctx, args) => {
    const borrower = await requireCurrentUser(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (!tool) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Tool not found." });
    }
    if (!tool.isAvailable) {
      throw new ConvexError({ code: "CONFLICT", message: "Tool is currently out on loan." });
    }
    if (tool.ownerId === borrower._id) {
      throw new ConvexError({ code: "INVALID_INPUT", message: "Cannot borrow your own tool." });
    }
    if (!args.startDate || !args.endDate || args.endDate < args.startDate) {
      throw new ConvexError({ code: "INVALID_INPUT", message: "End date must be >= start date." });
    }

    const now = Date.now();
    const loanId = await ctx.db.insert("loans", {
      toolId: tool._id,
      lenderId: tool.ownerId,
      borrowerId: borrower._id,
      startDate: args.startDate,
      endDate: args.endDate,
      status: "pending",
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.insert("automationEvents", {
      loanId,
      eventType: "loan.requested",
      status: "queued",
      summary: "Borrow request notification queued for n8n",
      idempotencyKey: `req:${loanId}:pending`,
      createdAt: now,
    });

    await ctx.scheduler.runAfter(0, internal.loans.dispatchWebhookEvent, {
      loanId,
      eventType: "loan.requested",
      status: "pending",
      toolName: tool.name,
      endDate: args.endDate,
      recipientRole: "lender",
      recipientFirstName: (await ctx.db.get(tool.ownerId))?.displayName?.split(" ")[0] ?? "Neighbor",
    });

    return loanId;
  },
});

export const respondToRequest = mutation({
  args: {
    loanId: v.id("loans"),
    decision: v.union(v.literal("approved"), v.literal("declined")),
  },
  handler: async (ctx, args) => {
    const caller = await requireCurrentUser(ctx);
    const loan = await ctx.db.get(args.loanId);
    if (!loan) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Loan request not found." });
    }
    assertLenderOrAdmin(caller, loan);
    if (loan.status !== "pending") {
      throw new ConvexError({ code: "CONFLICT", message: "Only pending requests can be updated." });
    }

    const now = Date.now();
    const tool = await ctx.db.get(loan.toolId);
    if (args.decision === "approved") {
      if (!tool || !tool.isAvailable) {
        throw new ConvexError({ code: "CONFLICT", message: "Tool is no longer available." });
      }
      await ctx.db.patch(tool._id, { isAvailable: false, updatedAt: now });
    }

    await ctx.db.patch(loan._id, { status: args.decision, updatedAt: now });
    const eventType = `loan.${args.decision}`;

    await ctx.db.insert("automationEvents", {
      loanId: loan._id,
      eventType,
      status: "queued",
      summary: `Status changed to ${args.decision} — n8n notification queued`,
      idempotencyKey: `status:${loan._id}:${args.decision}`,
      createdAt: now,
    });

    const borrower = await ctx.db.get(loan.borrowerId);
    await ctx.scheduler.runAfter(0, internal.loans.dispatchWebhookEvent, {
      loanId: loan._id,
      eventType,
      status: args.decision,
      toolName: tool?.name ?? "Tool",
      endDate: loan.endDate,
      recipientRole: "borrower",
      recipientFirstName: borrower?.displayName?.split(" ")[0] ?? "Neighbor",
    });

    return { ok: true, status: args.decision };
  },
});

export const markReturned = mutation({
  args: {
    loanId: v.id("loans"),
  },
  handler: async (ctx, args) => {
    const caller = await requireCurrentUser(ctx);
    const loan = await ctx.db.get(args.loanId);
    if (!loan) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Loan not found." });
    }
    assertLoanParticipantOrAdmin(caller, loan);
    if (loan.status !== "approved") {
      throw new ConvexError({ code: "CONFLICT", message: "Only approved loans can be marked returned." });
    }

    const now = Date.now();
    await ctx.db.patch(loan._id, { status: "returned", updatedAt: now });
    const tool = await ctx.db.get(loan.toolId);
    if (tool) {
      await ctx.db.patch(tool._id, { isAvailable: true, updatedAt: now });
    }

    await ctx.db.insert("automationEvents", {
      loanId: loan._id,
      eventType: "loan.returned",
      status: "queued",
      summary: "Tool returned — n8n notification queued",
      idempotencyKey: `status:${loan._id}:returned`,
      createdAt: now,
    });

    const lender = await ctx.db.get(loan.lenderId);
    await ctx.scheduler.runAfter(0, internal.loans.dispatchWebhookEvent, {
      loanId: loan._id,
      eventType: "loan.returned",
      status: "returned",
      toolName: tool?.name ?? "Tool",
      endDate: loan.endDate,
      recipientRole: "lender",
      recipientFirstName: lender?.displayName?.split(" ")[0] ?? "Neighbor",
    });

    return { ok: true };
  },
});

export const listMyRequests = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireCurrentUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", user._id))
      .order("desc")
      .collect();
    return Promise.all(loans.map((l) => enrichLoan(ctx, l)));
  },
});

export const listIncomingRequests = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireCurrentUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_lender", (q) => q.eq("lenderId", user._id))
      .order("desc")
      .collect();
    return Promise.all(loans.map((l) => enrichLoan(ctx, l)));
  },
});

export const listAllLoansAdmin = query({
  args: {},
  handler: async (ctx) => {
    const caller = await requireCurrentUser(ctx);
    assertAdmin(caller);
    const loans = await ctx.db.query("loans").order("desc").take(200);
    return Promise.all(loans.map((l) => enrichLoan(ctx, l)));
  },
});

/**
 * Outbound signed webhook action called asynchronously after loan state changes.
 * Sends ONLY the minimum non-sensitive fields required for notification copy.
 */
export const dispatchWebhookEvent = internalAction({
  args: {
    loanId: v.id("loans"),
    eventType: v.string(),
    status: v.string(),
    toolName: v.string(),
    endDate: v.string(),
    recipientRole: v.string(),
    recipientFirstName: v.string(),
  },
  handler: async (_ctx, args) => {
    const webhookUrl = process.env.N8N_REQUEST_WEBHOOK_URL;
    const secret = process.env.LENDLOOP_WEBHOOK_SECRET;
    if (!webhookUrl || !secret) {
      return { skipped: true, reason: "N8N_REQUEST_WEBHOOK_URL or LENDLOOP_WEBHOOK_SECRET unset" };
    }
    const payload = JSON.stringify({
      loanId: args.loanId,
      eventType: args.eventType,
      status: args.status,
      toolName: args.toolName,
      dueDate: args.endDate,
      recipientRole: args.recipientRole,
      recipientFirstName: args.recipientFirstName,
      emittedAtUtc: new Date().toISOString(),
    });
    const signed = await signWebhookPayload(secret, payload);
    const resp = await fetch(webhookUrl, {
      method: "POST",
      headers: signed.headers,
      body: payload,
    });
    return { delivered: resp.ok, httpStatus: resp.status };
  },
});

export const getOverdueLoansForN8n = internalQuery({
  args: {
    todayIsoDate: v.string(),
  },
  handler: async (ctx, args) => {
    const approvedLoans = await ctx.db
      .query("loans")
      .withIndex("by_status_end_date", (q) =>
        q.eq("status", "approved").lt("endDate", args.todayIsoDate),
      )
      .take(100);

    return Promise.all(
      approvedLoans.map(async (loan) => {
        const [tool, borrower] = await Promise.all([
          ctx.db.get(loan.toolId),
          ctx.db.get(loan.borrowerId),
        ]);
        return {
          loanId: loan._id,
          toolName: tool?.name ?? "Tool",
          dueDate: loan.endDate,
          borrowerFirstName: borrower?.displayName?.split(" ")[0] ?? "Neighbor",
          idempotencyKey: `overdue:${loan._id}:${args.todayIsoDate}`,
        };
      }),
    );
  },
});

/**
 * Idempotent reminder write-back: checks `by_idempotency_key` before writing so n8n retries
 * never create duplicate audit records or reminders.
 */
export const recordOverdueReminderIdempotent = internalMutation({
  args: {
    loanId: v.id("loans"),
    idempotencyKey: v.string(),
    summary: v.string(),
    status: v.string(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_idempotency_key", (q) => q.eq("idempotencyKey", args.idempotencyKey))
      .unique();
    if (existing) {
      return { duplicate: true, eventId: existing._id };
    }

    const loan = await ctx.db.get(args.loanId);
    if (!loan) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Loan not found for reminder write-back." });
    }

    const now = Date.now();
    await ctx.db.patch(loan._id, { lastReminderAt: now, updatedAt: now });
    const eventId = await ctx.db.insert("automationEvents", {
      loanId: loan._id,
      eventType: "loan.overdue_reminder",
      status: args.status,
      summary: args.summary,
      idempotencyKey: args.idempotencyKey,
      createdAt: now,
    });
    return { duplicate: false, eventId };
  },
});
