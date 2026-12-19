import { ConvexError, v } from "convex/values";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireRole, requireUserId } from "./lib/authz";

type EntityKind = Doc<"entities">["kind"];
type EdgeType = Doc<"edges">["type"];

const MAX_HOPS = 2;
const MAX_NODES = 50;

async function upsertEntity(
  ctx: MutationCtx,
  kind: EntityKind,
  key: string,
  label: string,
  isPublic: boolean,
  extra: Partial<Doc<"entities">> = {},
): Promise<Id<"entities">> {
  const existing = await ctx.db.query("entities").withIndex("by_kind_key", (q) => q.eq("kind", kind).eq("key", key)).unique();
  if (existing) {
    if (Object.keys(extra).length) await ctx.db.patch("entities", existing._id, extra);
    return existing._id;
  }
  return ctx.db.insert("entities", { kind, key, label, public: isPublic, createdAt: Date.now(), ...extra });
}

async function upsertEdge(
  ctx: MutationCtx,
  sourceId: Id<"entities">,
  targetId: Id<"entities">,
  type: EdgeType,
  fields: { basis: Doc<"edges">["basis"]; strength: Doc<"edges">["strength"]; signals: string[]; evidenceIds: string[]; similarity?: number },
) {
  const existing = await ctx.db
    .query("edges")
    .withIndex("by_source_target_type", (q) => q.eq("sourceId", sourceId).eq("targetId", targetId).eq("type", type))
    .unique();
  const now = Date.now();
  if (existing) {
    // Never downgrade a reviewed edge or resurrect a removed one automatically.
    if (existing.basis === "reviewed" || existing.removed) return existing._id;
    await ctx.db.patch("edges", existing._id, { ...fields, updatedAt: now });
    return existing._id;
  }
  return ctx.db.insert("edges", { sourceId, targetId, type, ...fields, removed: false, createdAt: now, updatedAt: now });
}

async function edgesOf(ctx: QueryCtx, entityId: Id<"entities">) {
  const out = await ctx.db.query("edges").withIndex("by_source", (q) => q.eq("sourceId", entityId)).take(200);
  const inc = await ctx.db.query("edges").withIndex("by_target", (q) => q.eq("targetId", entityId)).take(200);
  return [...out, ...inc].filter((e) => !e.removed);
}

/**
 * Records a finished investigation's public indicators and proposes links to
 * earlier reports. A report-to-report link is `strong` only when at least two
 * independent signals agree; every link stays `inferred` until a reviewer
 * approves it. Only reviewed strong links form campaigns.
 */
export const recordScan = internalMutation({
  args: {
    scanId: v.id("scans"),
    domains: v.array(v.string()),
    patternMatches: v.array(v.object({ patternKey: v.string(), title: v.string(), matchType: v.string(), similarity: v.union(v.number(), v.null()) })),
    financialSignals: v.array(v.string()),
    category: v.union(v.string(), v.null()),
    evidenceIds: v.array(v.string()),
    similarityThreshold: v.number(),
  },
  handler: async (ctx, args) => {
    const scan = await ctx.db.get("scans", args.scanId);
    if (!scan) throw new ConvexError({ code: "NOT_FOUND" });
    const reportId = await upsertEntity(ctx, "report", args.scanId, "Redacted report", false, {
      refId: args.scanId,
      ownerId: scan.ownerId,
      attributes: { financialSignals: args.financialSignals, category: args.category },
    });
    const evidence = args.evidenceIds.slice(0, 20).map((id) => `finding:${args.scanId}:${id}`);

    const domainIds: Id<"entities">[] = [];
    for (const d of args.domains.slice(0, 10)) {
      const id = await upsertEntity(ctx, "domain", d.toLowerCase(), d.toLowerCase(), true);
      domainIds.push(id);
      await upsertEdge(ctx, reportId, id, "REPORT_HAS_DOMAIN", { basis: "exact", strength: "strong", signals: ["domain_observed_in_report"], evidenceIds: evidence });
    }

    const patternIds: Id<"entities">[] = [];
    for (const m of args.patternMatches.slice(0, 8)) {
      const isExact = m.matchType.startsWith("exact");
      if (!isExact && (m.similarity === null || m.similarity < args.similarityThreshold)) continue;
      const id = await upsertEntity(ctx, "pattern", m.patternKey, m.title, true);
      patternIds.push(id);
      await upsertEdge(ctx, reportId, id, "REPORT_MATCHES_PATTERN", {
        basis: m.matchType === "exact_domain" ? "exact" : "inferred",
        strength: "weak",
        signals: [m.matchType],
        evidenceIds: evidence,
        similarity: m.similarity ?? undefined,
      });
    }

    // Candidate related reports reachable through a shared domain or pattern.
    const candidates = new Map<Id<"entities">, Set<string>>();
    const addSignal = (id: Id<"entities">, s: string) => {
      if (id === reportId) return;
      if (!candidates.has(id)) candidates.set(id, new Set());
      candidates.get(id)!.add(s);
    };
    for (const d of domainIds) {
      for (const e of await ctx.db.query("edges").withIndex("by_target", (q) => q.eq("targetId", d)).take(100))
        if (!e.removed && e.type === "REPORT_HAS_DOMAIN") addSignal(e.sourceId, "shared_domain");
    }
    for (const p of patternIds) {
      for (const e of await ctx.db.query("edges").withIndex("by_target", (q) => q.eq("targetId", p)).take(100))
        if (!e.removed && e.type === "REPORT_MATCHES_PATTERN") addSignal(e.sourceId, "shared_scam_pattern");
    }
    const mine = new Set(args.financialSignals);
    let proposed = 0;
    for (const [otherId, signals] of [...candidates.entries()].slice(0, 25)) {
      const other = await ctx.db.get("entities", otherId);
      if (!other || other.kind !== "report") continue;
      const sharedFinancial = (other.attributes?.financialSignals ?? []).filter((s) => mine.has(s));
      if (sharedFinancial.length) signals.add("shared_payment_demand");
      const list = [...signals].sort();
      await upsertEdge(ctx, reportId, otherId, "REPORT_RELATED_TO", {
        basis: "inferred",
        strength: list.length >= 2 ? "strong" : "weak",
        signals: sharedFinancial.length ? [...list, ...sharedFinancial.map((s) => `payment:${s}`)] : list,
        evidenceIds: [...evidence, `report:${other.refId ?? otherId}`],
      });
      proposed++;
    }
    return { reportEntityId: reportId, domains: domainIds.length, patterns: patternIds.length, candidateLinks: proposed };
  },
});

/** Union-find over reviewed strong links; each component of 2+ entities is a campaign. */
async function rebuildCampaigns(ctx: MutationCtx) {
  const reviewed = (await ctx.db.query("edges").take(4000)).filter(
    (e) => !e.removed && e.basis === "reviewed" && e.strength === "strong" && (e.type === "REPORT_RELATED_TO" || e.type === "PATTERN_SIMILAR_TO"),
  );
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    if (!parent.has(x)) parent.set(x, x);
    const p = parent.get(x)!;
    if (p === x) return x;
    const r = find(p);
    parent.set(x, r);
    return r;
  };
  for (const e of reviewed) parent.set(find(e.sourceId), find(e.targetId));
  const groups = new Map<string, Id<"entities">[]>();
  for (const x of parent.keys()) {
    const r = find(x);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r)!.push(x as Id<"entities">);
  }

  // Membership edges are derived data: drop and rebuild them.
  for (const e of await ctx.db.query("edges").take(4000)) {
    if (e.type === "PATTERN_IN_CAMPAIGN" || e.type === "REPORT_IN_CAMPAIGN") await ctx.db.delete("edges", e._id);
  }
  const liveKeys = new Set<string>();
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    members.sort();
    const campaignKey = `cmp_${members[0]}`;
    liveKeys.add(campaignKey);
    const docs = (await Promise.all(members.map((m) => ctx.db.get("entities", m)))).filter((d): d is Doc<"entities"> => d !== null);
    const categories = [...new Set(docs.map((d) => d.attributes?.category ?? null).filter((c): c is string => !!c))];
    const name = `Campaign of ${docs.length} linked ${categories.length ? categories.join("/") : "scam"} items`;
    const entityId = await upsertEntity(ctx, "campaign", campaignKey, name, true);
    for (const d of docs) {
      await upsertEdge(ctx, d._id, entityId, d.kind === "report" ? "REPORT_IN_CAMPAIGN" : "PATTERN_IN_CAMPAIGN", {
        basis: "reviewed", strength: "strong", signals: ["connected_component_of_reviewed_links"], evidenceIds: [],
      });
    }
    const existing = await ctx.db.query("campaigns").withIndex("by_campaignKey", (q) => q.eq("campaignKey", campaignKey)).unique();
    const now = Date.now();
    if (existing) await ctx.db.patch("campaigns", existing._id, { name, memberEntityIds: members, categories, status: "active", updatedAt: now });
    else await ctx.db.insert("campaigns", { campaignKey, name, entityId, memberEntityIds: members, categories, status: "active", createdAt: now, updatedAt: now });
  }
  for (const c of await ctx.db.query("campaigns").take(500)) {
    if (!liveKeys.has(c.campaignKey) && c.status === "active") await ctx.db.patch("campaigns", c._id, { status: "dissolved", updatedAt: Date.now() });
  }
}

async function applyEdgeReview(ctx: MutationCtx, reviewerId: Id<"users">, edgeId: Id<"edges">, decision: "approve" | "remove", notes?: string) {
  const edge = await ctx.db.get("edges", edgeId);
  if (!edge) throw new ConvexError({ code: "NOT_FOUND" });
  if (decision === "approve") await ctx.db.patch("edges", edgeId, { basis: "reviewed", reviewedBy: reviewerId, updatedAt: Date.now() });
  else await ctx.db.patch("edges", edgeId, { removed: true, reviewedBy: reviewerId, updatedAt: Date.now() });
  await ctx.db.insert("reviews", { targetType: "edge", targetId: edgeId, reviewerId, decision, notes, createdAt: Date.now() });
  await rebuildCampaigns(ctx);
  return { edgeId, decision };
}

export const reviewEdge = mutation({
  args: { edgeId: v.id("edges"), decision: v.union(v.literal("approve"), v.literal("remove")), notes: v.optional(v.string()) },
  handler: async (ctx, { edgeId, decision, notes }) => {
    const userId = await requireUserId(ctx);
    await requireRole(ctx, userId, ["reviewer", "admin"]);
    return applyEdgeReview(ctx, userId, edgeId, decision, notes);
  },
});

export const reviewEdgeForUser = internalMutation({
  args: { userId: v.id("users"), edgeId: v.id("edges"), decision: v.union(v.literal("approve"), v.literal("remove")), notes: v.optional(v.string()) },
  handler: async (ctx, { userId, edgeId, decision, notes }) => {
    await requireRole(ctx, userId, ["reviewer", "admin"]);
    return applyEdgeReview(ctx, userId, edgeId, decision, notes);
  },
});

/** Seed path: a curated, reviewed similarity link between two synthetic patterns. */
export const seedPatternLink = internalMutation({
  args: { a: v.string(), aTitle: v.string(), b: v.string(), bTitle: v.string(), category: v.string(), signals: v.array(v.string()) },
  handler: async (ctx, { a, aTitle, b, bTitle, category, signals }) => {
    const attributes = { financialSignals: [], category };
    const aId = await upsertEntity(ctx, "pattern", a, aTitle, true, { attributes });
    const bId = await upsertEntity(ctx, "pattern", b, bTitle, true, { attributes });
    await upsertEdge(ctx, aId, bId, "PATTERN_SIMILAR_TO", {
      basis: "reviewed", strength: signals.length >= 2 ? "strong" : "weak", signals, evidenceIds: [`pattern:${a}`, `pattern:${b}`],
    });
    await rebuildCampaigns(ctx);
    return null;
  },
});

export const removeReportEntity = internalMutation({
  args: { scanId: v.id("scans") },
  handler: async (ctx, { scanId }) => {
    const ent = await ctx.db.query("entities").withIndex("by_kind_key", (q) => q.eq("kind", "report").eq("key", scanId)).unique();
    if (!ent) return null;
    let touchedReviewed = false;
    for (const e of await edgesOf(ctx, ent._id)) {
      if (e.basis === "reviewed") touchedReviewed = true;
      await ctx.db.delete("edges", e._id);
    }
    // Removed edges are filtered by edgesOf; delete them too so nothing points at the entity.
    for (const e of await ctx.db.query("edges").withIndex("by_source", (q) => q.eq("sourceId", ent._id)).take(200)) await ctx.db.delete("edges", e._id);
    for (const e of await ctx.db.query("edges").withIndex("by_target", (q) => q.eq("targetId", ent._id)).take(200)) await ctx.db.delete("edges", e._id);
    await ctx.db.delete("entities", ent._id);
    if (touchedReviewed) await rebuildCampaigns(ctx);
    return null;
  },
});

// ---------------------------------------------------------------- reads

async function listActive(ctx: QueryCtx) {
  const rows = await ctx.db.query("campaigns").order("desc").take(100);
  return rows
    .filter((c) => c.status === "active")
    .map((c) => ({ campaignId: c._id, name: c.name, categories: c.categories, memberCount: c.memberEntityIds.length, updatedAt: c.updatedAt }));
}

/**
 * React Flow graph around a campaign: BFS up to 2 hops and 50 nodes.
 * Other users' reports are shown only as opaque "Redacted report" nodes,
 * with no scan id and no evidence ids.
 */
async function buildGraph(ctx: QueryCtx, campaignId: Id<"campaigns">, viewerId: Id<"users">) {
  const campaign = await ctx.db.get("campaigns", campaignId);
  if (!campaign) throw new ConvexError({ code: "NOT_FOUND" });
  const nodes = new Map<Id<"entities">, { doc: Doc<"entities">; hop: number }>();
  const edges = new Map<Id<"edges">, Doc<"edges">>();
  const root = await ctx.db.get("entities", campaign.entityId);
  if (!root) throw new ConvexError({ code: "NOT_FOUND" });
  nodes.set(root._id, { doc: root, hop: 0 });
  let frontier = [root._id];
  for (let hop = 1; hop <= MAX_HOPS && frontier.length; hop++) {
    const next: Id<"entities">[] = [];
    for (const id of frontier) {
      for (const e of await edgesOf(ctx, id)) {
        const other = e.sourceId === id ? e.targetId : e.sourceId;
        if (!nodes.has(other)) {
          if (nodes.size >= MAX_NODES) continue;
          const doc = await ctx.db.get("entities", other);
          if (!doc) continue;
          nodes.set(other, { doc, hop });
          next.push(other);
        }
        edges.set(e._id, e);
      }
    }
    frontier = next;
  }

  const isForeignReport = (d: Doc<"entities">) => d.kind === "report" && d.ownerId !== viewerId;
  const perHop = new Map<number, number>();
  const rfNodes = [...nodes.values()].map(({ doc, hop }) => {
    const i = perHop.get(hop) ?? 0;
    perHop.set(hop, i + 1);
    const own = doc.kind === "report" && doc.ownerId === viewerId;
    return {
      id: doc._id,
      type: doc.kind,
      position: { x: hop * 320, y: i * 90 },
      data: {
        label: doc.kind === "report" ? (own ? "Your report" : "Redacted report") : doc.label,
        kind: doc.kind,
        scanId: own ? doc.refId : undefined,
        category: doc.attributes?.category ?? undefined,
      },
    };
  });
  const rfEdges = [...edges.values()]
    .filter((e) => nodes.has(e.sourceId) && nodes.has(e.targetId))
    .map((e) => {
      const hidesPrivate = isForeignReport(nodes.get(e.sourceId)!.doc) || isForeignReport(nodes.get(e.targetId)!.doc);
      return {
        id: e._id,
        source: e.sourceId,
        target: e.targetId,
        label: e.type,
        animated: e.basis === "inferred",
        data: {
          type: e.type,
          basis: e.basis,
          strength: e.strength,
          signals: e.signals,
          similarity: e.similarity ?? null,
          evidenceIds: hidesPrivate ? [] : e.evidenceIds,
        },
      };
    });
  return {
    campaign: { campaignId: campaign._id, name: campaign.name, categories: campaign.categories, status: campaign.status },
    nodes: rfNodes,
    edges: rfEdges,
    metadata: {
      exactMatches: rfEdges.filter((e) => e.data.basis === "exact").length,
      inferredMatches: rfEdges.filter((e) => e.data.basis === "inferred").length,
      reviewedMatches: rfEdges.filter((e) => e.data.basis === "reviewed").length,
      truncated: nodes.size >= MAX_NODES,
      maxHops: MAX_HOPS,
      maxNodes: MAX_NODES,
    },
  };
}

export const list = query({ args: {}, handler: async (ctx) => { await requireUserId(ctx); return listActive(ctx); } });
export const listInternal = internalQuery({ args: {}, handler: async (ctx) => listActive(ctx) });

export const graph = query({
  args: { campaignId: v.id("campaigns") },
  handler: async (ctx, { campaignId }) => buildGraph(ctx, campaignId, await requireUserId(ctx)),
});
export const graphForUser = internalQuery({
  args: { userId: v.id("users"), campaignId: v.id("campaigns") },
  handler: async (ctx, { userId, campaignId }) => buildGraph(ctx, campaignId, userId),
});

export const getInternal = internalQuery({
  args: { campaignId: v.id("campaigns") },
  handler: async (ctx, { campaignId }) => {
    const c = await ctx.db.get("campaigns", campaignId);
    if (!c) throw new ConvexError({ code: "NOT_FOUND" });
    return { campaignId: c._id, name: c.name, categories: c.categories, status: c.status, memberCount: c.memberEntityIds.length, createdAt: c.createdAt, updatedAt: c.updatedAt };
  },
});

/** Campaigns that a given report belongs to (for the trust report). */
export const forScan = internalQuery({
  args: { scanId: v.id("scans") },
  handler: async (ctx, { scanId }) => {
    const ent = await ctx.db.query("entities").withIndex("by_kind_key", (q) => q.eq("kind", "report").eq("key", scanId)).unique();
    if (!ent) return { campaigns: [], candidateLinks: [] };
    const es = await edgesOf(ctx, ent._id);
    const campaigns = [];
    for (const e of es.filter((x) => x.type === "REPORT_IN_CAMPAIGN")) {
      const target = await ctx.db.get("entities", e.targetId);
      if (!target) continue;
      const c = await ctx.db.query("campaigns").withIndex("by_campaignKey", (q) => q.eq("campaignKey", target.key)).unique();
      if (c && c.status === "active") campaigns.push({ campaignId: c._id, name: c.name });
    }
    const candidateLinks = es
      .filter((x) => x.type === "REPORT_RELATED_TO")
      .map((x) => ({ edgeId: x._id, basis: x.basis, strength: x.strength, signals: x.signals }));
    return { campaigns, candidateLinks };
  },
});
