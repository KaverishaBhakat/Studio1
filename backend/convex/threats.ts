import { ConvexError, v } from "convex/values";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireRole, requireUserId } from "./lib/authz";
import { vReputationVerdict } from "./schema";

const FEED_TTL_MS = 60 * 60 * 1000;

async function latestVersion(ctx: QueryCtx) {
  const last = await ctx.db.query("threatFeedVersions").withIndex("by_version").order("desc").first();
  return last?.version ?? 0;
}

async function bumpVersion(ctx: MutationCtx, change: "add" | "revoke", indicatorId: string) {
  const version = (await latestVersion(ctx)) + 1;
  await ctx.db.insert("threatFeedVersions", { version, change, indicatorId, createdAt: Date.now() });
  return version;
}

function feedItem(i: Doc<"threatIndicators">) {
  return {
    indicatorId: i.indicatorId,
    target: i.target,
    scope: i.scope,
    verdict: i.verdict,
    source: i.source,
    evidenceRefs: i.evidenceRefs,
    createdAt: i.createdAt,
    expiresAt: i.expiresAt,
    policyVersion: i.policyVersion,
    reviewStatus: i.reviewStatus,
    synthetic: i.synthetic,
  };
}

async function findIndicator(ctx: QueryCtx, indicatorId: string) {
  const row = await ctx.db.query("threatIndicators").withIndex("by_indicatorId", (q) => q.eq("indicatorId", indicatorId)).unique();
  if (!row) throw new ConvexError({ code: "NOT_FOUND" });
  return row;
}

async function applyReview(
  ctx: MutationCtx,
  reviewerId: Id<"users">,
  indicatorId: string,
  decision: "approve" | "reject" | "revoke",
  notes?: string,
) {
  const row = await findIndicator(ctx, indicatorId);
  const patch: Partial<Doc<"threatIndicators">> = {};
  if (decision === "approve") {
    if (row.reviewStatus !== "pending") throw new ConvexError({ code: "INVALID_STATE", status: row.reviewStatus });
    if (row.expiresAt <= Date.now()) throw new ConvexError({ code: "EXPIRED" });
    patch.reviewStatus = "approved";
    patch.addedVersion = await bumpVersion(ctx, "add", indicatorId);
  } else if (decision === "reject") {
    if (row.reviewStatus !== "pending") throw new ConvexError({ code: "INVALID_STATE", status: row.reviewStatus });
    patch.reviewStatus = "rejected";
  } else {
    if (row.reviewStatus !== "approved") throw new ConvexError({ code: "INVALID_STATE", status: row.reviewStatus });
    patch.reviewStatus = "revoked";
    patch.revokedVersion = await bumpVersion(ctx, "revoke", indicatorId);
  }
  await ctx.db.patch("threatIndicators", row._id, patch);
  await ctx.db.insert("reviews", { targetType: "threatIndicator", targetId: indicatorId, reviewerId, decision, notes, createdAt: Date.now() });
  return { indicatorId, reviewStatus: patch.reviewStatus };
}

const vIndicatorIn = {
  indicatorId: v.string(),
  target: v.string(),
  scope: v.union(v.literal("domain"), v.literal("url")),
  verdict: vReputationVerdict,
  source: v.string(),
  evidenceRefs: v.array(v.string()),
  expiresAt: v.number(),
  policyVersion: v.string(),
  synthetic: v.boolean(),
};

/**
 * Proposes an indicator for review. Always enters as `pending`: nothing
 * reaches the shared feed without a reviewer, so AI output cannot poison it.
 */
export const propose = internalMutation({
  args: vIndicatorIn,
  handler: async (ctx, args) => {
    if (args.verdict !== "VERIFIED_MALICIOUS" && args.verdict !== "SUSPICIOUS")
      throw new ConvexError({ code: "INVALID_VERDICT" });
    const existing = await ctx.db.query("threatIndicators").withIndex("by_indicatorId", (q) => q.eq("indicatorId", args.indicatorId)).unique();
    if (existing) return { indicatorId: args.indicatorId, reviewStatus: existing.reviewStatus, created: false };
    await ctx.db.insert("threatIndicators", { ...args, createdAt: Date.now(), reviewStatus: "pending" });
    return { indicatorId: args.indicatorId, reviewStatus: "pending", created: true };
  },
});

/** Reviewed indicators matching a normalized host or URL. */
export const lookup = internalQuery({
  args: { targets: v.array(v.string()), now: v.number() },
  handler: async (ctx, { targets, now }) => {
    const out = [];
    for (const target of targets.slice(0, 10)) {
      const rows = await ctx.db.query("threatIndicators").withIndex("by_target", (q) => q.eq("target", target)).take(10);
      for (const r of rows) if (r.reviewStatus === "approved" && r.expiresAt > now) out.push(feedItem(r));
    }
    return out;
  },
});

/** Incremental feed: approved additions and revocations after `since`. */
export const feed = internalQuery({
  args: { since: v.number(), now: v.number() },
  handler: async (ctx, { since, now }) => {
    const added = await ctx.db.query("threatIndicators").withIndex("by_addedVersion", (q) => q.gt("addedVersion", since)).take(1000);
    const revoked = await ctx.db.query("threatIndicators").withIndex("by_revokedVersion", (q) => q.gt("revokedVersion", since)).take(1000);
    return {
      version: await latestVersion(ctx),
      expiresAt: now + FEED_TTL_MS,
      add: added.filter((i) => i.reviewStatus === "approved" && i.expiresAt > now).map(feedItem),
      revoke: revoked.map((i) => ({ indicatorId: i.indicatorId, target: i.target, revokedVersion: i.revokedVersion })),
    };
  },
});

export const reviewForUser = internalMutation({
  args: { userId: v.id("users"), indicatorId: v.string(), decision: v.union(v.literal("approve"), v.literal("reject"), v.literal("revoke")), notes: v.optional(v.string()) },
  handler: async (ctx, { userId, indicatorId, decision, notes }) => {
    await requireRole(ctx, userId, ["reviewer", "admin"]);
    return applyReview(ctx, userId, indicatorId, decision, notes);
  },
});

export const review = mutation({
  args: { indicatorId: v.string(), decision: v.union(v.literal("approve"), v.literal("reject"), v.literal("revoke")), notes: v.optional(v.string()) },
  handler: async (ctx, { indicatorId, decision, notes }) => {
    const userId = await requireUserId(ctx);
    await requireRole(ctx, userId, ["reviewer", "admin"]);
    return applyReview(ctx, userId, indicatorId, decision, notes);
  },
});

export const pending = query({
  args: {},
  handler: async (ctx) => {
    await requireRole(ctx, await requireUserId(ctx), ["reviewer", "admin"]);
    return (await ctx.db.query("threatIndicators").withIndex("by_reviewStatus", (q) => q.eq("reviewStatus", "pending")).take(100)).map(feedItem);
  },
});

/** Cron: expired approved indicators are revoked so extensions drop their rules. */
export const expireIndicators = internalMutation({
  args: {},
  handler: async (ctx) => {
    const expired = await ctx.db.query("threatIndicators").withIndex("by_expiry", (q) => q.lt("expiresAt", Date.now())).take(200);
    let n = 0;
    for (const i of expired) {
      if (i.reviewStatus !== "approved") continue;
      await ctx.db.patch("threatIndicators", i._id, { reviewStatus: "revoked", revokedVersion: await bumpVersion(ctx, "revoke", i.indicatorId) });
      n++;
    }
    return n;
  },
});

/** Seed/demo path: synthetic fixtures approved by the operator running the seed script. */
export const seedApprovedSynthetic = internalMutation({
  args: vIndicatorIn,
  handler: async (ctx, args) => {
    if (!args.synthetic) throw new ConvexError({ code: "ONLY_SYNTHETIC" });
    const existing = await ctx.db.query("threatIndicators").withIndex("by_indicatorId", (q) => q.eq("indicatorId", args.indicatorId)).unique();
    if (existing) return { indicatorId: args.indicatorId, created: false };
    const addedVersion = await bumpVersion(ctx, "add", args.indicatorId);
    await ctx.db.insert("threatIndicators", { ...args, createdAt: Date.now(), reviewStatus: "approved", addedVersion });
    return { indicatorId: args.indicatorId, created: true };
  },
});

// ---------------------------------------------------------------- reputation verdict cache

export const cacheGet = internalQuery({
  args: { key: v.string(), now: v.number() },
  handler: async (ctx, { key, now }) => {
    const row = await ctx.db.query("reputationCache").withIndex("by_key", (q) => q.eq("key", key)).unique();
    if (!row || row.expiresAt <= now) return null;
    return { verdict: row.verdict, sources: row.sources, checkedAt: row.checkedAt, expiresAt: row.expiresAt };
  },
});

export const cachePut = internalMutation({
  args: { key: v.string(), verdict: vReputationVerdict, sources: v.array(v.any()), checkedAt: v.number(), expiresAt: v.number() },
  handler: async (ctx, args) => {
    const row = await ctx.db.query("reputationCache").withIndex("by_key", (q) => q.eq("key", args.key)).unique();
    if (row) await ctx.db.patch("reputationCache", row._id, args);
    else await ctx.db.insert("reputationCache", args);
    return null;
  },
});

export const cacheCleanup = internalMutation({
  args: {},
  handler: async (ctx) => {
    const old = await ctx.db.query("reputationCache").withIndex("by_expiry", (q) => q.lt("expiresAt", Date.now())).take(500);
    for (const r of old) await ctx.db.delete("reputationCache", r._id);
    return old.length;
  },
});
