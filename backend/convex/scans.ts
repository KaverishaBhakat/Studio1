import { ConvexError, v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { env, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { assertOwner, requireUserId } from "./lib/authz";
import { enforceRateLimit } from "./lib/rateLimit";
import { vInputType, vScanStatus, vVerification } from "./schema";

const TERMINAL = new Set(["completed", "partial", "failed"]);
const DAY = 24 * 60 * 60 * 1000;

function intEnv(raw: string | undefined, fallback: number) {
  const n = raw ? Number(raw) : NaN;
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

// ---------------------------------------------------------------- helpers

async function appendEvent(
  ctx: MutationCtx,
  scan: Doc<"scans">,
  type: string,
  data?: unknown,
  eventKey?: string,
): Promise<boolean> {
  const key = eventKey ?? `${scan.attempt}:${type}:${scan.nextEventSeq}`;
  const dup = await ctx.db
    .query("events")
    .withIndex("by_scan_eventKey", (q) => q.eq("scanId", scan._id).eq("eventKey", key))
    .unique();
  if (dup) return false;
  const seq = scan.nextEventSeq;
  await ctx.db.insert("events", {
    scanId: scan._id,
    ownerId: scan.ownerId,
    seq,
    attempt: scan.attempt,
    eventKey: key,
    type,
    data,
    createdAt: Date.now(),
  });
  await ctx.db.patch("scans", scan._id, { nextEventSeq: seq + 1, updatedAt: Date.now() });
  scan.nextEventSeq = seq + 1;
  return true;
}

/** Rejects writes from an attempt that is no longer current, or to a finished scan. */
async function liveScan(ctx: MutationCtx, scanId: Id<"scans">, attempt: number) {
  const scan = await ctx.db.get("scans", scanId);
  if (!scan) return { ok: false as const, reason: "not_found" };
  if (scan.attempt !== attempt) return { ok: false as const, reason: "stale_attempt" };
  if (TERMINAL.has(scan.status)) return { ok: false as const, reason: "already_terminal" };
  return { ok: true as const, scan };
}

function publicScan(scan: Doc<"scans">) {
  const { imageStorageId: _s, nextEventSeq: _n, ...rest } = scan;
  return { scanId: scan._id, ...rest, hasImage: scan.imageStorageId !== undefined };
}

async function getOwned(ctx: QueryCtx, scanId: Id<"scans">, userId: Id<"users">) {
  return assertOwner(await ctx.db.get("scans", scanId), userId);
}

async function listFindings(ctx: QueryCtx, scanId: Id<"scans">) {
  return ctx.db.query("findings").withIndex("by_scan", (q) => q.eq("scanId", scanId)).take(500);
}

async function listEvents(ctx: QueryCtx, scanId: Id<"scans">, afterSeq: number) {
  return ctx.db
    .query("events")
    .withIndex("by_scan_seq", (q) => q.eq("scanId", scanId).gt("seq", afterSeq))
    .take(200);
}

async function getReport(ctx: QueryCtx, scan: Doc<"scans">) {
  if (!scan.reportId) return null;
  return (await ctx.db.get("reports", scan.reportId))?.report ?? null;
}

/** Deletes a scan and everything derived from it. Bounded fan-out per scan. */
export async function deleteScanCascade(ctx: MutationCtx, scan: Doc<"scans">) {
  for (const f of await ctx.db.query("findings").withIndex("by_scan", (q) => q.eq("scanId", scan._id)).take(1000))
    await ctx.db.delete("findings", f._id);
  for (const e of await ctx.db.query("events").withIndex("by_scan_seq", (q) => q.eq("scanId", scan._id)).take(1000))
    await ctx.db.delete("events", e._id);
  for (const r of await ctx.db.query("reports").withIndex("by_scan", (q) => q.eq("scanId", scan._id)).take(20))
    await ctx.db.delete("reports", r._id);
  if (scan.imageStorageId) await ctx.storage.delete(scan.imageStorageId);
  await ctx.runMutation(internal.campaigns.removeReportEntity, { scanId: scan._id });
  await ctx.db.delete("scans", scan._id);
}

// ---------------------------------------------------------------- public (dashboard, Convex Auth)

export const list = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, { paginationOpts }) => {
    const userId = await requireUserId(ctx);
    const page = await ctx.db
      .query("scans")
      .withIndex("by_owner_created", (q) => q.eq("ownerId", userId))
      .order("desc")
      .paginate(paginationOpts);
    return { ...page, page: page.page.map(publicScan) };
  },
});

export const get = query({
  args: { scanId: v.id("scans") },
  handler: async (ctx, { scanId }) => publicScan(await getOwned(ctx, scanId, await requireUserId(ctx))),
});

export const findings = query({
  args: { scanId: v.id("scans") },
  handler: async (ctx, { scanId }) => {
    await getOwned(ctx, scanId, await requireUserId(ctx));
    return listFindings(ctx, scanId);
  },
});

export const events = query({
  args: { scanId: v.id("scans"), afterSeq: v.optional(v.number()) },
  handler: async (ctx, { scanId, afterSeq }) => {
    await getOwned(ctx, scanId, await requireUserId(ctx));
    return listEvents(ctx, scanId, afterSeq ?? -1);
  },
});

export const report = query({
  args: { scanId: v.id("scans") },
  handler: async (ctx, { scanId }) => getReport(ctx, await getOwned(ctx, scanId, await requireUserId(ctx))),
});

export const remove = mutation({
  args: { scanId: v.id("scans") },
  handler: async (ctx, { scanId }) => {
    const scan = assertOwner(await ctx.db.get("scans", scanId), await requireUserId(ctx));
    await deleteScanCascade(ctx, scan);
    return null;
  },
});

// ---------------------------------------------------------------- service-facing (signed calls from FastAPI)

export const createForUser = internalMutation({
  args: {
    userId: v.id("users"),
    inputType: vInputType,
    redactedInput: v.string(),
    imageStorageId: v.optional(v.id("_storage")),
    qr: v.optional(v.any()),
    language: v.string(),
    consent: v.object({ externalAi: v.boolean(), externalImage: v.boolean(), reputationLookup: v.boolean() }),
    privacy: v.object({ detectedTypes: v.array(v.string()), redactedCount: v.number(), limitations: v.array(v.string()) }),
    source: v.union(v.literal("dashboard"), v.literal("extension"), v.literal("api")),
    preEvents: v.array(v.object({ type: v.string(), data: v.optional(v.any()) })),
  },
  handler: async (ctx, args) => {
    const user = await ctx.db.get("users", args.userId);
    if (!user) throw new ConvexError({ code: "UNAUTHENTICATED" });
    if (args.redactedInput.length > 20_000) throw new ConvexError({ code: "INPUT_TOO_LARGE" });
    await enforceRateLimit(ctx, `scan:${args.userId}`, intEnv(env.MAX_SCANS_PER_HOUR, 30), 60 * 60 * 1000);

    const now = Date.now();
    const { userId, preEvents, ...fields } = args;
    const scanId = await ctx.db.insert("scans", {
      ...fields,
      ownerId: userId,
      imageExpiresAt: args.imageStorageId ? now + intEnv(env.RAW_UPLOAD_RETENTION_HOURS, 24) * 3600_000 : undefined,
      status: "queued",
      attempt: 1,
      heartbeatAt: now,
      nextEventSeq: 0,
      createdAt: now,
      updatedAt: now,
      retentionExpiresAt: now + intEnv(env.SCAN_RETENTION_DAYS, 30) * DAY,
    });
    const scan = (await ctx.db.get("scans", scanId))!;
    await appendEvent(ctx, scan, "SCAN_CREATED");
    for (const e of preEvents) await appendEvent(ctx, scan, e.type, e.data);
    await ctx.scheduler.runAfter(0, internal.jobs.dispatch, { scanId, attempt: 1 });
    return scanId;
  },
});

export const listForUser = internalQuery({
  args: { userId: v.id("users"), cursor: v.union(v.string(), v.null()), numItems: v.number() },
  handler: async (ctx, { userId, cursor, numItems }) => {
    const page = await ctx.db
      .query("scans")
      .withIndex("by_owner_created", (q) => q.eq("ownerId", userId))
      .order("desc")
      .paginate({ cursor, numItems: Math.min(Math.max(numItems, 1), 100) });
    return { page: page.page.map(publicScan), isDone: page.isDone, continueCursor: page.continueCursor };
  },
});

export const getForUser = internalQuery({
  args: { userId: v.id("users"), scanId: v.id("scans") },
  handler: async (ctx, { userId, scanId }) => publicScan(await getOwned(ctx, scanId, userId)),
});

export const findingsForUser = internalQuery({
  args: { userId: v.id("users"), scanId: v.id("scans") },
  handler: async (ctx, { userId, scanId }) => {
    await getOwned(ctx, scanId, userId);
    return listFindings(ctx, scanId);
  },
});

export const eventsForUser = internalQuery({
  args: { userId: v.id("users"), scanId: v.id("scans"), afterSeq: v.number() },
  handler: async (ctx, { userId, scanId, afterSeq }) => {
    await getOwned(ctx, scanId, userId);
    return listEvents(ctx, scanId, afterSeq);
  },
});

export const reportForUser = internalQuery({
  args: { userId: v.id("users"), scanId: v.id("scans") },
  handler: async (ctx, { userId, scanId }) => {
    const scan = await getOwned(ctx, scanId, userId);
    return { status: scan.status, report: await getReport(ctx, scan) };
  },
});

export const removeForUser = internalMutation({
  args: { userId: v.id("users"), scanId: v.id("scans") },
  handler: async (ctx, { userId, scanId }) => {
    await deleteScanCascade(ctx, assertOwner(await ctx.db.get("scans", scanId), userId));
    return null;
  },
});

/** Job payload for dispatch. Internal only. */
export const jobPayload = internalQuery({
  args: { scanId: v.id("scans") },
  handler: async (ctx, { scanId }) => {
    const scan = await ctx.db.get("scans", scanId);
    if (!scan) return null;
    return {
      scanId,
      ownerId: scan.ownerId,
      attempt: scan.attempt,
      status: scan.status,
      inputType: scan.inputType,
      redactedInput: scan.redactedInput,
      language: scan.language,
      consent: scan.consent,
      privacy: scan.privacy,
      qr: scan.qr ?? null,
      imageUrl: scan.imageStorageId ? await ctx.storage.getUrl(scan.imageStorageId) : null,
    };
  },
});

// ---------------------------------------------------------------- job callbacks (attempt-checked)

export const heartbeat = internalMutation({
  args: { scanId: v.id("scans"), attempt: v.number(), status: v.optional(vScanStatus) },
  handler: async (ctx, { scanId, attempt, status }) => {
    const live = await liveScan(ctx, scanId, attempt);
    if (!live.ok) return { accepted: false, reason: live.reason };
    if (status && TERMINAL.has(status)) return { accepted: false, reason: "terminal_status_via_heartbeat" };
    await ctx.db.patch("scans", scanId, { heartbeatAt: Date.now(), updatedAt: Date.now(), ...(status ? { status } : {}) });
    return { accepted: true };
  },
});

export const recordEvent = internalMutation({
  args: { scanId: v.id("scans"), attempt: v.number(), eventKey: v.string(), type: v.string(), data: v.optional(v.any()) },
  handler: async (ctx, { scanId, attempt, eventKey, type, data }) => {
    const live = await liveScan(ctx, scanId, attempt);
    if (!live.ok) return { accepted: false, reason: live.reason };
    const inserted = await appendEvent(ctx, live.scan, type, data, `${attempt}:${eventKey}`);
    await ctx.db.patch("scans", scanId, { heartbeatAt: Date.now() });
    return { accepted: true, duplicate: !inserted };
  },
});

const vFindingIn = v.object({
  findingId: v.string(),
  agent: v.string(),
  indicatorType: v.string(),
  evidenceGroup: v.string(),
  severity: v.number(),
  excerpt: v.optional(v.string()),
  sourceRef: v.optional(v.string()),
  observedAt: v.number(),
  verification: vVerification,
  independenceGroup: v.string(),
  origin: v.union(v.literal("deterministic"), v.literal("ai"), v.literal("provider"), v.literal("retrieval")),
  explanation: v.string(),
});

export const complete = internalMutation({
  args: {
    scanId: v.id("scans"),
    attempt: v.number(),
    status: v.union(v.literal("completed"), v.literal("partial")),
    findings: v.array(vFindingIn),
    report: v.any(),
    riskScore: v.union(v.number(), v.null()),
    riskBand: v.string(),
    coverage: v.number(),
    claimedOrganization: v.optional(v.string()),
    senderDomain: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const live = await liveScan(ctx, args.scanId, args.attempt);
    if (!live.ok) return { accepted: false, reason: live.reason };
    const scan = live.scan;
    if (args.findings.length > 300) throw new ConvexError({ code: "TOO_MANY_FINDINGS" });

    // A retried attempt replaces whatever an earlier attempt managed to write.
    for (const f of await ctx.db.query("findings").withIndex("by_scan", (q) => q.eq("scanId", scan._id)).take(1000))
      await ctx.db.delete("findings", f._id);
    for (const f of args.findings) {
      await ctx.db.insert("findings", { ...f, scanId: scan._id, ownerId: scan.ownerId, attempt: args.attempt });
    }
    // Every finding a report cites must exist.
    const ids = new Set(args.findings.map((f) => f.findingId));
    const cited: string[] = Array.isArray(args.report?.findings)
      ? args.report.findings.flatMap((f: { evidenceIds?: string[] }) => f.evidenceIds ?? [])
      : [];
    const missing = cited.filter((id) => !ids.has(id));
    if (missing.length) throw new ConvexError({ code: "INVALID_EVIDENCE_REFERENCE", missing: missing.slice(0, 10) });

    const now = Date.now();
    const reportId = await ctx.db.insert("reports", {
      scanId: scan._id,
      ownerId: scan.ownerId,
      attempt: args.attempt,
      report: args.report,
      createdAt: now,
    });
    await ctx.db.patch("scans", scan._id, {
      status: args.status,
      reportId,
      riskScore: args.riskScore,
      riskBand: args.riskBand,
      coverage: args.coverage,
      claimedOrganization: args.claimedOrganization,
      senderDomain: args.senderDomain,
      completedAt: now,
      updatedAt: now,
      heartbeatAt: now,
    });
    await appendEvent(ctx, scan, args.status === "completed" ? "SCAN_COMPLETED" : "SCAN_PARTIAL", {
      riskBand: args.riskBand,
      coverage: args.coverage,
    });
    return { accepted: true, reportId };
  },
});

export const fail = internalMutation({
  args: { scanId: v.id("scans"), attempt: v.number(), error: v.string() },
  handler: async (ctx, { scanId, attempt, error }) => {
    const live = await liveScan(ctx, scanId, attempt);
    if (!live.ok) return { accepted: false, reason: live.reason };
    await ctx.db.patch("scans", scanId, { status: "failed", error: error.slice(0, 300), completedAt: Date.now(), updatedAt: Date.now() });
    await appendEvent(ctx, live.scan, "SCAN_FAILED", { error: error.slice(0, 300) });
    return { accepted: true };
  },
});

export const markDispatchFailed = internalMutation({
  args: { scanId: v.id("scans"), attempt: v.number(), reason: v.string() },
  handler: async (ctx, { scanId, attempt, reason }) => {
    const live = await liveScan(ctx, scanId, attempt);
    if (!live.ok) return null;
    await appendEvent(ctx, live.scan, "DISPATCH_FAILED", { reason: reason.slice(0, 200) });
    return null;
  },
});

/** Cron: re-dispatch a stale job once; fail it after that. Survives FastAPI restarts. */
export const recoverStale = internalMutation({
  // staleAfterMs is for operators/tests (`npx convex run`); the cron uses the default.
  args: { staleAfterMs: v.optional(v.number()) },
  handler: async (ctx, { staleAfterMs }) => {
    const cutoff = Date.now() - (staleAfterMs ?? 120_000);
    let handled = 0;
    for (const status of ["queued", "extracting", "investigating", "synthesizing"] as const) {
      const stale = await ctx.db
        .query("scans")
        .withIndex("by_status_heartbeat", (q) => q.eq("status", status).lt("heartbeatAt", cutoff))
        .take(50);
      for (const scan of stale) {
        handled++;
        if (scan.attempt < 2) {
          const attempt = scan.attempt + 1;
          await ctx.db.patch("scans", scan._id, { attempt, status: "queued", heartbeatAt: Date.now(), updatedAt: Date.now() });
          const fresh = (await ctx.db.get("scans", scan._id))!;
          await appendEvent(ctx, fresh, "SCAN_RETRIED", { attempt });
          await ctx.scheduler.runAfter(0, internal.jobs.dispatch, { scanId: scan._id, attempt });
        } else {
          await ctx.db.patch("scans", scan._id, { status: "failed", error: "Job stalled after retry", completedAt: Date.now(), updatedAt: Date.now() });
          await appendEvent(ctx, scan, "SCAN_FAILED", { error: "Job stalled after retry" });
        }
      }
    }
    return handled;
  },
});

/** Cron: retention. Deletes expired raw uploads (24 h) and expired scans (30 d). */
export const cleanupRetention = internalMutation({
  // asOf is for operators/tests (`npx convex run`); the cron uses the current time.
  args: { asOf: v.optional(v.number()), imagesOnly: v.optional(v.boolean()) },
  handler: async (ctx, { asOf, imagesOnly }) => {
    const now = asOf ?? Date.now();
    const images = await ctx.db
      .query("scans")
      .withIndex("by_image_expiry", (q) => q.gt("imageExpiresAt", 0).lt("imageExpiresAt", now))
      .take(100);
    for (const s of images) {
      if (s.imageStorageId) await ctx.storage.delete(s.imageStorageId);
      await ctx.db.patch("scans", s._id, { imageStorageId: undefined, imageExpiresAt: undefined });
    }
    if (imagesOnly) return { images: images.length, scans: 0 };
    const expired = await ctx.db.query("scans").withIndex("by_retention", (q) => q.lt("retentionExpiresAt", now)).take(25);
    for (const s of expired) await deleteScanCascade(ctx, s);
    return { images: images.length, scans: expired.length };
  },
});

/** Storage upload URL for the sanitized image (FastAPI uploads after stripping metadata). */
export const generateUploadUrl = internalMutation({
  args: {},
  handler: async (ctx) => ctx.storage.generateUploadUrl(),
});
