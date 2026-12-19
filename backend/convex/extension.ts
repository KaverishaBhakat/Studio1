import { v } from "convex/values";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { assertOwner, requireUserId } from "./lib/authz";
import { enforceRateLimit } from "./lib/rateLimit";

const MAX_ACTIVE_SESSIONS = 5;

export const createSession = internalMutation({
  args: { userId: v.id("users"), sessionId: v.string(), scopes: v.array(v.string()), ttlSeconds: v.number(), label: v.optional(v.string()) },
  handler: async (ctx, { userId, sessionId, scopes, ttlSeconds, label }) => {
    await enforceRateLimit(ctx, `extsession:${userId}`, 20, 60 * 60 * 1000);
    const now = Date.now();
    const active = await ctx.db
      .query("deviceSessions")
      .withIndex("by_owner_expiry", (q) => q.eq("ownerId", userId).gt("expiresAt", now))
      .take(50);
    // Oldest live sessions are revoked first when the cap is reached.
    const live = active.filter((s) => !s.revokedAt).sort((a, b) => a.createdAt - b.createdAt);
    for (const s of live.slice(0, Math.max(0, live.length - MAX_ACTIVE_SESSIONS + 1))) {
      await ctx.db.patch("deviceSessions", s._id, { revokedAt: now });
    }
    const expiresAt = now + ttlSeconds * 1000;
    await ctx.db.insert("deviceSessions", { sessionId, ownerId: userId, scopes, label, createdAt: now, expiresAt });
    return { sessionId, expiresAt };
  },
});

/** Used by FastAPI on every extension request (cached briefly there). */
export const checkSession = internalQuery({
  args: { sessionId: v.string(), now: v.number() },
  handler: async (ctx, { sessionId, now }) => {
    const s = await ctx.db.query("deviceSessions").withIndex("by_sessionId", (q) => q.eq("sessionId", sessionId)).unique();
    if (!s || s.revokedAt || s.expiresAt <= now) return null;
    return { ownerId: s.ownerId, scopes: s.scopes, expiresAt: s.expiresAt };
  },
});

export const revokeForUser = internalMutation({
  args: { userId: v.id("users"), sessionId: v.string() },
  handler: async (ctx, { userId, sessionId }) => {
    const s = assertOwner(await ctx.db.query("deviceSessions").withIndex("by_sessionId", (q) => q.eq("sessionId", sessionId)).unique(), userId);
    if (!s.revokedAt) await ctx.db.patch("deviceSessions", s._id, { revokedAt: Date.now() });
    return null;
  },
});

export const mySessions = query({
  args: {},
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const rows = await ctx.db.query("deviceSessions").withIndex("by_owner_expiry", (q) => q.eq("ownerId", userId)).order("desc").take(50);
    return rows.map(({ sessionId, scopes, label, createdAt, expiresAt, revokedAt }) => ({ sessionId, scopes, label, createdAt, expiresAt, revokedAt }));
  },
});

export const revoke = mutation({
  args: { sessionId: v.string() },
  handler: async (ctx, { sessionId }) => {
    const userId = await requireUserId(ctx);
    const s = assertOwner(await ctx.db.query("deviceSessions").withIndex("by_sessionId", (q) => q.eq("sessionId", sessionId)).unique(), userId);
    if (!s.revokedAt) await ctx.db.patch("deviceSessions", s._id, { revokedAt: Date.now() });
    return null;
  },
});

export const cleanupSessions = internalMutation({
  args: {},
  handler: async (ctx) => {
    const old = await ctx.db.query("deviceSessions").withIndex("by_expiry", (q) => q.lt("expiresAt", Date.now() - 24 * 3600_000)).take(500);
    for (const s of old) await ctx.db.delete("deviceSessions", s._id);
    return old.length;
  },
});
