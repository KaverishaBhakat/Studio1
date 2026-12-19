import { v } from "convex/values";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { requireRole, requireUserId } from "./lib/authz";
import { vRole } from "./schema";

/** Convex Auth `createUser` callback for the username/password method. */
export const createUserPassword = internalMutation({
  args: { method: v.object({ name: v.literal("usernamePassword"), profile: v.object({}) }) },
  returns: v.id("users"),
  handler: async (ctx) => {
    return await ctx.db.insert("users", { role: "user", createdAt: Date.now() });
  },
});

/** Current user's profile. Also used by FastAPI to resolve a bearer token to a user. */
export const me = query({
  args: {},
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const user = await ctx.db.get("users", userId);
    if (!user) return null;
    return { userId, role: user.role, name: user.name ?? null, preferredLanguage: user.preferredLanguage ?? null };
  },
});

export const updateProfile = mutation({
  args: { name: v.optional(v.string()), preferredLanguage: v.optional(v.union(v.literal("en"), v.literal("hi"), v.literal("bn"))) },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    if (args.name !== undefined && args.name.length > 80) throw new Error("name too long");
    await ctx.db.patch("users", userId, args);
    return null;
  },
});

/** Admins grant reviewer/admin roles. */
export const setRole = mutation({
  args: { userId: v.id("users"), role: vRole },
  handler: async (ctx, { userId, role }) => {
    const callerId = await requireUserId(ctx);
    await requireRole(ctx, callerId, ["admin"]);
    await ctx.db.patch("users", userId, { role });
    return null;
  },
});

/** Bootstrap path for the first admin: run with `npx convex run users:setRoleInternal` (deploy-key holders only). */
export const setRoleInternal = internalMutation({
  args: { userId: v.id("users"), role: vRole },
  handler: async (ctx, { userId, role }) => {
    await ctx.db.patch("users", userId, { role });
    return null;
  },
});

export const getRole = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, { userId }) => (await ctx.db.get("users", userId))?.role ?? null,
});
