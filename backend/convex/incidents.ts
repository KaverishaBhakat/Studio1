import { v } from "convex/values";
import { internalMutation, internalQuery, query } from "./_generated/server";
import { assertOwner, requireUserId } from "./lib/authz";
import { enforceRateLimit } from "./lib/rateLimit";

const vTimeline = v.array(v.object({ at: v.number(), description: v.string() }));

function clampTimeline(t: { at: number; description: string }[]) {
  return t.slice(0, 50).map((e) => ({ at: e.at, description: e.description.slice(0, 500) }));
}

export const createForUser = internalMutation({
  args: { userId: v.id("users"), scanId: v.optional(v.id("scans")), scenarios: v.array(v.string()), language: v.string(), timeline: vTimeline, plan: v.any() },
  handler: async (ctx, { userId, scanId, scenarios, language, timeline, plan }) => {
    await enforceRateLimit(ctx, `incident:${userId}`, 30, 60 * 60 * 1000);
    if (scanId) assertOwner(await ctx.db.get("scans", scanId), userId);
    const now = Date.now();
    return ctx.db.insert("incidents", {
      ownerId: userId, scanId, scenarios, language, timeline: clampTimeline(timeline), plan, status: "open", createdAt: now, updatedAt: now,
    });
  },
});

export const getForUser = internalQuery({
  args: { userId: v.id("users"), incidentId: v.id("incidents") },
  handler: async (ctx, { userId, incidentId }) => assertOwner(await ctx.db.get("incidents", incidentId), userId),
});

export const updateForUser = internalMutation({
  args: {
    userId: v.id("users"),
    incidentId: v.id("incidents"),
    scenarios: v.optional(v.array(v.string())),
    timeline: v.optional(vTimeline),
    plan: v.optional(v.any()),
    status: v.optional(v.union(v.literal("open"), v.literal("resolved"))),
    language: v.optional(v.string()),
    completedSteps: v.optional(v.array(v.string())),
  },
  handler: async (ctx, { userId, incidentId, timeline, ...rest }) => {
    if (rest.completedSteps) rest.completedSteps = [...new Set(rest.completedSteps)].slice(0, 100).map((k) => k.slice(0, 120));
    assertOwner(await ctx.db.get("incidents", incidentId), userId);
    const patch = Object.fromEntries(Object.entries(rest).filter(([, val]) => val !== undefined));
    await ctx.db.patch("incidents", incidentId, { ...patch, ...(timeline ? { timeline: clampTimeline(timeline) } : {}), updatedAt: Date.now() });
    return ctx.db.get("incidents", incidentId);
  },
});

export const removeForUser = internalMutation({
  args: { userId: v.id("users"), incidentId: v.id("incidents") },
  handler: async (ctx, { userId, incidentId }) => {
    assertOwner(await ctx.db.get("incidents", incidentId), userId);
    await ctx.db.delete("incidents", incidentId);
    return null;
  },
});

export const mine = query({
  args: {},
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    return ctx.db.query("incidents").withIndex("by_owner", (q) => q.eq("ownerId", userId)).order("desc").take(50);
  },
});
