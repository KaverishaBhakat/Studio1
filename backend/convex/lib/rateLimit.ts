import { ConvexError } from "convex/values";
import type { MutationCtx } from "../_generated/server";

/** Fixed-window limiter stored in Convex so it survives restarts and is shared by all callers. */
export async function enforceRateLimit(ctx: MutationCtx, key: string, limit: number, windowMs: number) {
  const now = Date.now();
  const row = await ctx.db.query("rateLimits").withIndex("by_key", (q) => q.eq("key", key)).unique();
  if (!row || now - row.windowStart >= windowMs) {
    if (row) await ctx.db.patch("rateLimits", row._id, { windowStart: now, count: 1 });
    else await ctx.db.insert("rateLimits", { key, windowStart: now, count: 1 });
    return;
  }
  if (row.count >= limit) {
    throw new ConvexError({ code: "RATE_LIMITED", retryAfterMs: row.windowStart + windowMs - now });
  }
  await ctx.db.patch("rateLimits", row._id, { count: row.count + 1 });
}
