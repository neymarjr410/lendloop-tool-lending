import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { TOOL_CATEGORIES, TOOL_CONDITIONS } from "./schema";
import {
  assertAdmin,
  assertListingOwnerOrAdmin,
  requireCurrentUser,
} from "./lib/auth";

/**
 * Sync signed-in Clerk user into Convex users table on login.
 * Never grants admin role from client parameters; first-time bootstrap only via server logic or DB seed.
 */
export const syncCurrentUser = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new ConvexError({ code: "UNAUTHENTICATED", message: "Sign in required." });
    }
    const existing = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .unique();

    const displayName = identity.name ?? identity.nickname ?? "Neighbor";
    const email = identity.email ?? "";
    if (existing) {
      if (existing.displayName !== displayName || existing.email !== email) {
        await ctx.db.patch(existing._id, { displayName, email });
      }
      return {
        _id: existing._id,
        role: existing.role,
        isTrustedLender: existing.isTrustedLender,
        displayName,
      };
    }

    const userId = await ctx.db.insert("users", {
      clerkId: identity.subject,
      role: "user",
      isTrustedLender: false,
      displayName,
      email,
      createdAt: Date.now(),
    });
    return {
      _id: userId,
      role: "user" as const,
      isTrustedLender: false,
      displayName,
    };
  },
});

export const getCurrentUserProfile = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      return null;
    }
    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .unique();
    if (!user) {
      return null;
    }
    return {
      _id: user._id,
      role: user.role,
      isTrustedLender: user.isTrustedLender,
      displayName: user.displayName,
    };
  },
});

/**
 * PUBLIC READ-ONLY QUERY:
 * Strict data minimization — returns ONLY `{ _id, name, category }` for available tools.
 * Zero owner names, emails, descriptions, or IDs are ever exposed unauthenticated.
 */
export const listPublicTools = query({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db
      .query("tools")
      .withIndex("by_available", (q) => q.eq("isAvailable", true))
      .order("desc")
      .take(100);

    return rows.map((tool) => ({
      _id: tool._id,
      name: tool.name,
      category: tool.category,
    }));
  },
});

export const listAuthenticatedTools = query({
  args: {
    category: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireCurrentUser(ctx);
    const allTools = await ctx.db.query("tools").order("desc").take(200);
    const filtered =
      args.category && args.category !== "all"
        ? allTools.filter((t) => t.category === args.category)
        : allTools;

    return Promise.all(
      filtered.map(async (tool) => {
        const owner = await ctx.db.get(tool.ownerId);
        return {
          _id: tool._id,
          name: tool.name,
          category: tool.category,
          condition: tool.condition,
          shortDescription: tool.shortDescription,
          isAvailable: tool.isAvailable,
          ownerId: tool.ownerId,
          lenderName: owner?.displayName ?? "Neighbor",
          lenderTrusted: owner?.isTrustedLender ?? false,
          createdAt: tool.createdAt,
        };
      }),
    );
  },
});

export const listMyListings = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireCurrentUser(ctx);
    return ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
      .order("desc")
      .collect();
  },
});

export const createTool = mutation({
  args: {
    name: v.string(),
    category: TOOL_CATEGORIES,
    condition: TOOL_CONDITIONS,
    shortDescription: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    const cleanName = args.name.trim();
    const cleanDesc = args.shortDescription.trim();
    if (cleanName.length < 2 || cleanName.length > 80) {
      throw new ConvexError({ code: "INVALID_INPUT", message: "Tool name must be 2-80 chars." });
    }
    if (cleanDesc.length < 4 || cleanDesc.length > 280) {
      throw new ConvexError({ code: "INVALID_INPUT", message: "Description must be 4-280 chars." });
    }
    const now = Date.now();
    return ctx.db.insert("tools", {
      name: cleanName,
      category: args.category,
      condition: args.condition,
      shortDescription: cleanDesc,
      ownerId: user._id,
      isAvailable: true,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const updateTool = mutation({
  args: {
    toolId: v.id("tools"),
    name: v.optional(v.string()),
    category: v.optional(TOOL_CATEGORIES),
    condition: v.optional(TOOL_CONDITIONS),
    shortDescription: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (!tool) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Tool not found." });
    }
    // Only the listing owner can edit their tool details
    if (tool.ownerId !== user._id) {
      throw new ConvexError({ code: "FORBIDDEN", message: "You can only edit your own listings." });
    }
    await ctx.db.patch(tool._id, {
      ...(args.name !== undefined ? { name: args.name.trim() } : {}),
      ...(args.category !== undefined ? { category: args.category } : {}),
      ...(args.condition !== undefined ? { condition: args.condition } : {}),
      ...(args.shortDescription !== undefined
        ? { shortDescription: args.shortDescription.trim() }
        : {}),
      updatedAt: Date.now(),
    });
    return { ok: true };
  },
});

export const deleteTool = mutation({
  args: {
    toolId: v.id("tools"),
  },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (!tool) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Tool not found." });
    }
    // Enforces owner-only delete for regular users, any-tool removal for admins
    assertListingOwnerOrAdmin(user, tool);
    await ctx.db.delete(tool._id);
    return { ok: true };
  },
});

export const setTrustedLender = mutation({
  args: {
    targetUserId: v.id("users"),
    isTrusted: v.boolean(),
  },
  handler: async (ctx, args) => {
    const caller = await requireCurrentUser(ctx);
    assertAdmin(caller);
    const target = await ctx.db.get(args.targetUserId);
    if (!target) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Target user not found." });
    }
    await ctx.db.patch(target._id, { isTrustedLender: args.isTrusted });
    return { ok: true, userId: target._id, isTrustedLender: args.isTrusted };
  },
});

export const listUsersAdmin = query({
  args: {},
  handler: async (ctx) => {
    const caller = await requireCurrentUser(ctx);
    assertAdmin(caller);
    const users = await ctx.db.query("users").collect();
    return users.map((u) => ({
      _id: u._id,
      displayName: u.displayName,
      role: u.role,
      isTrustedLender: u.isTrustedLender,
    }));
  },
});
