import { v } from "convex/values";
import { env, internalAction, internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { randomNonce, sign } from "./lib/hmac";

/**
 * Sends one signed job to FastAPI. Idempotent per (scanId, attempt): FastAPI
 * dedupes on that pair, and Convex rejects callbacks from any other attempt.
 * A failed POST leaves the scan queued; the stale-job cron retries it once.
 */
export const dispatch = internalAction({
  args: { scanId: v.id("scans"), attempt: v.number() },
  handler: async (ctx, { scanId, attempt }) => {
    const payload = await ctx.runQuery(internal.scans.jobPayload, { scanId });
    if (!payload || payload.attempt !== attempt || payload.status !== "queued") return null;

    const body = JSON.stringify({ job: payload });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const nonce = randomNonce();
    const signature = await sign(env.INTERNAL_SIGNING_SECRET, timestamp, nonce, body);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const res = await fetch(`${env.BACKEND_URL.replace(/\/$/, "")}/internal/jobs`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-fraudx-timestamp": timestamp,
          "x-fraudx-nonce": nonce,
          "x-fraudx-signature": signature,
        },
        body,
        signal: controller.signal,
      });
      if (!res.ok) {
        await ctx.runMutation(internal.scans.markDispatchFailed, { scanId, attempt, reason: `HTTP ${res.status}` });
      }
    } catch (e) {
      await ctx.runMutation(internal.scans.markDispatchFailed, {
        scanId,
        attempt,
        reason: e instanceof Error ? e.name : "network_error",
      });
    } finally {
      clearTimeout(timer);
    }
    return null;
  },
});

/** Records a nonce; returns false if it was already used (replay). */
export const consumeNonce = internalMutation({
  args: { nonce: v.string(), expiresAt: v.number() },
  handler: async (ctx, { nonce, expiresAt }) => {
    const seen = await ctx.db.query("replayNonces").withIndex("by_nonce", (q) => q.eq("nonce", nonce)).unique();
    if (seen) return false;
    await ctx.db.insert("replayNonces", { nonce, expiresAt });
    return true;
  },
});

export const cleanupNonces = internalMutation({
  args: {},
  handler: async (ctx) => {
    const old = await ctx.db.query("replayNonces").withIndex("by_expiry", (q) => q.lt("expiresAt", Date.now())).take(500);
    for (const n of old) await ctx.db.delete("replayNonces", n._id);
    return old.length;
  },
});
