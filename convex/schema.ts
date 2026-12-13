import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const TOOL_CATEGORIES = v.union(
  v.literal("power tools"),
  v.literal("garden"),
  v.literal("kitchen"),
  v.literal("camping"),
  v.literal("automotive"),
  v.literal("other"),
);

export const TOOL_CONDITIONS = v.union(
  v.literal("like-new"),
  v.literal("good"),
  v.literal("fair"),
);

export const LOAN_STATUSES = v.union(
  v.literal("pending"),
  v.literal("approved"),
  v.literal("declined"),
  v.literal("returned"),
);

export default defineSchema({
  users: defineTable({
    clerkId: v.string(),
    role: v.union(v.literal("admin"), v.literal("user")),
    isTrustedLender: v.boolean(),
    displayName: v.string(),
    email: v.string(),
    createdAt: v.number(),
  })
    .index("by_clerk_id", ["clerkId"])
    .index("by_role", ["role"]),

  tools: defineTable({
    name: v.string(),
    category: TOOL_CATEGORIES,
    condition: TOOL_CONDITIONS,
    shortDescription: v.string(),
    ownerId: v.id("users"),
    isAvailable: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_owner", ["ownerId"])
    .index("by_category_available", ["category", "isAvailable"])
    .index("by_available", ["isAvailable"]),

  loans: defineTable({
    toolId: v.id("tools"),
    lenderId: v.id("users"),
    borrowerId: v.id("users"),
    startDate: v.string(),
    endDate: v.string(),
    status: LOAN_STATUSES,
    lastReminderAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_borrower", ["borrowerId"])
    .index("by_lender", ["lenderId"])
    .index("by_tool", ["toolId"])
    .index("by_status_end_date", ["status", "endDate"]),

  automationEvents: defineTable({
    loanId: v.id("loans"),
    eventType: v.string(),
    status: v.string(),
    summary: v.string(),
    idempotencyKey: v.string(),
    createdAt: v.number(),
  })
    .index("by_loan", ["loanId", "createdAt"])
    .index("by_idempotency_key", ["idempotencyKey"]),
});
