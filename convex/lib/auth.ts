import { ConvexError } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

type AnyCtx = QueryCtx | MutationCtx;

/**
 * Look up the authenticated Clerk identity inside Convex and resolve the matching user record.
 * All role checks derive strictly from server-side database state, never client payloads.
 */
export async function getOptionalCurrentUser(ctx: AnyCtx): Promise<Doc<"users"> | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) {
    return null;
  }
  const user = await ctx.db
    .query("users")
    .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
    .unique();
  return user ?? null;
}

export async function requireCurrentUser(ctx: AnyCtx): Promise<Doc<"users">> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) {
    throw new ConvexError({ code: "UNAUTHENTICATED", message: "Sign in required." });
  }
  const user = await ctx.db
    .query("users")
    .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
    .unique();
  if (!user) {
    throw new ConvexError({
      code: "USER_NOT_PROVISIONED",
      message: "User profile not synced. Refresh or call syncCurrentUser.",
    });
  }
  return user;
}

export function assertAdmin(user: Doc<"users">): void {
  if (user.role !== "admin") {
    throw new ConvexError({
      code: "FORBIDDEN",
      message: "Admin privileges required for this action.",
    });
  }
}

export function assertListingOwnerOrAdmin(user: Doc<"users">, tool: Doc<"tools">): void {
  if (user.role !== "admin" && tool.ownerId !== user._id) {
    throw new ConvexError({
      code: "FORBIDDEN",
      message: "You can only manage your own tool listings.",
    });
  }
}

export function assertLenderOrAdmin(user: Doc<"users">, loan: Doc<"loans">): void {
  if (user.role !== "admin" && loan.lenderId !== user._id) {
    throw new ConvexError({
      code: "FORBIDDEN",
      message: "Only the tool owner may approve or decline this borrow request.",
    });
  }
}

export function assertLoanParticipantOrAdmin(user: Doc<"users">, loan: Doc<"loans">): void {
  if (user.role !== "admin" && loan.lenderId !== user._id && loan.borrowerId !== user._id) {
    throw new ConvexError({
      code: "FORBIDDEN",
      message: "You do not have permission to act on this loan.",
    });
  }
}
