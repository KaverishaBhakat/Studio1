import { v } from "convex/values";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { EMBEDDING_DIMENSIONS } from "./schema";

async function shape(ctx: QueryCtx, p: Doc<"scamPatterns">, extra: Record<string, unknown>) {
  const source = await ctx.db.query("sources").withIndex("by_sourceId", (q) => q.eq("sourceId", p.sourceId)).unique();
  return {
    patternId: p._id,
    patternKey: p.patternKey,
    title: p.title,
    category: p.category,
    language: p.language,
    verified: p.verified,
    synthetic: p.synthetic,
    campaignKey: p.campaignKey ?? null,
    excerpt: p.text.slice(0, 280),
    source: source
      ? { sourceId: source.sourceId, kind: source.kind, title: source.title, url: source.url ?? null, observedAt: source.observedAt }
      : { sourceId: p.sourceId, kind: "unknown", title: "Source record missing", url: null, observedAt: null },
    ...extra,
  };
}

export const upsertSource = internalMutation({
  args: {
    sourceId: v.string(),
    kind: v.union(v.literal("synthetic"), v.literal("provider"), v.literal("reviewed_report"), v.literal("public_reference")),
    title: v.string(),
    url: v.optional(v.string()),
    publisher: v.optional(v.string()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db.query("sources").withIndex("by_sourceId", (q) => q.eq("sourceId", args.sourceId)).unique();
    if (existing) await ctx.db.patch("sources", existing._id, args);
    else await ctx.db.insert("sources", { ...args, observedAt: Date.now() });
    return null;
  },
});

export const upsert = internalMutation({
  args: {
    patternKey: v.string(),
    title: v.string(),
    text: v.string(),
    category: v.string(),
    language: v.string(),
    sourceId: v.string(),
    verified: v.boolean(),
    synthetic: v.boolean(),
    campaignKey: v.optional(v.string()),
    indicators: v.object({ domains: v.array(v.string()), keywords: v.array(v.string()) }),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db.query("scamPatterns").withIndex("by_patternKey", (q) => q.eq("patternKey", args.patternKey)).unique();
    if (existing) {
      // Text changed: the old embedding no longer describes it.
      const stale = existing.text !== args.text;
      await ctx.db.patch("scamPatterns", existing._id, {
        ...args,
        ...(stale ? { embedding: undefined, embeddingVersion: undefined } : {}),
      });
      return existing._id;
    }
    return ctx.db.insert("scamPatterns", { ...args, createdAt: Date.now() });
  },
});

export const listNeedingEmbedding = internalQuery({
  args: { embeddingVersion: v.string() },
  handler: async (ctx, { embeddingVersion }) => {
    const all = await ctx.db.query("scamPatterns").take(1000);
    return all
      .filter((p) => p.embeddingVersion !== embeddingVersion)
      .map((p) => ({ patternId: p._id, text: `${p.title}\n${p.text}` }));
  },
});

export const setEmbedding = internalMutation({
  args: { patternId: v.id("scamPatterns"), embedding: v.array(v.float64()), embeddingVersion: v.string() },
  handler: async (ctx, { patternId, embedding, embeddingVersion }) => {
    if (embedding.length !== EMBEDDING_DIMENSIONS) throw new Error(`embedding must have ${EMBEDDING_DIMENSIONS} dimensions`);
    await ctx.db.patch("scamPatterns", patternId, { embedding, embeddingVersion });
    return null;
  },
});

export const stats = internalQuery({
  args: {},
  handler: async (ctx) => {
    const all = await ctx.db.query("scamPatterns").take(1000);
    return {
      total: all.length,
      verified: all.filter((p) => p.verified).length,
      embedded: all.filter((p) => p.embedding !== undefined).length,
      embeddingVersions: [...new Set(all.map((p) => p.embeddingVersion ?? null))],
    };
  },
});

/**
 * Exact indicator matching over reviewed patterns: shared domains, or at
 * least two of a pattern's keywords present in the redacted text.
 * This is the fallback when embeddings or vector search are unavailable.
 */
export const exactMatch = internalQuery({
  args: { text: v.string(), domains: v.array(v.string()), category: v.optional(v.string()), limit: v.number() },
  handler: async (ctx, { text, domains, category, limit }) => {
    const lower = text.toLowerCase();
    const domainSet = new Set(domains.map((d) => d.toLowerCase()));
    const candidates = category
      ? await ctx.db.query("scamPatterns").withIndex("by_category_verified", (q) => q.eq("category", category).eq("verified", true)).take(500)
      : await ctx.db.query("scamPatterns").withIndex("by_verified", (q) => q.eq("verified", true)).take(500);
    const hits = [];
    for (const p of candidates) {
      const domainHits = p.indicators.domains.filter((d) => domainSet.has(d.toLowerCase()));
      const keywordHits = p.indicators.keywords.filter((k) => lower.includes(k.toLowerCase()));
      if (domainHits.length === 0 && keywordHits.length < 2) continue;
      hits.push({ p, domainHits, keywordHits, rank: domainHits.length * 10 + keywordHits.length });
    }
    hits.sort((a, b) => b.rank - a.rank);
    return Promise.all(
      hits.slice(0, limit).map((h) =>
        shape(ctx, h.p, {
          matchType: h.domainHits.length ? "exact_domain" : "exact_keywords",
          similarity: null,
          matchedIndicators: { domains: h.domainHits, keywords: h.keywordHits },
        }),
      ),
    );
  },
});

export const fetchMatches = internalQuery({
  args: { hits: v.array(v.object({ id: v.id("scamPatterns"), score: v.number() })) },
  handler: async (ctx, { hits }) => {
    const out = [];
    for (const h of hits) {
      const p = await ctx.db.get("scamPatterns", h.id);
      // Defence in depth: the vector filter already restricts to verified patterns.
      if (!p || !p.verified) continue;
      out.push(await shape(ctx, p, { matchType: "vector", similarity: h.score, matchedIndicators: { domains: [], keywords: [] } }));
    }
    return out;
  },
});

/** Convex Vector Search over reviewed patterns. Similarity is not a fraud probability. */
export const vectorSearch = internalAction({
  args: { vector: v.array(v.float64()), limit: v.number(), category: v.optional(v.string()) },
  handler: async (ctx, { vector, limit, category }): Promise<unknown[]> => {
    if (vector.length !== EMBEDDING_DIMENSIONS) throw new Error(`query vector must have ${EMBEDDING_DIMENSIONS} dimensions`);
    const results = await ctx.vectorSearch("scamPatterns", "by_embedding", {
      vector,
      limit: Math.min(Math.max(limit, 1), 32),
      filter: category ? (q) => q.eq("category", category) : (q) => q.eq("verified", true),
    });
    return ctx.runQuery(internal.patterns.fetchMatches, {
      hits: results.map((r) => ({ id: r._id as Id<"scamPatterns">, score: r._score })),
    });
  },
});

// ---------------------------------------------------------------- official-domain references

export const upsertOfficialDomains = internalMutation({
  args: { organization: v.string(), domains: v.array(v.string()), sourceId: v.string(), reviewed: v.boolean() },
  handler: async (ctx, args) => {
    const organizationKey = args.organization.trim().toLowerCase();
    const existing = await ctx.db.query("officialDomains").withIndex("by_organizationKey", (q) => q.eq("organizationKey", organizationKey)).unique();
    if (existing) await ctx.db.patch("officialDomains", existing._id, { ...args, organizationKey });
    else await ctx.db.insert("officialDomains", { ...args, organizationKey });
    return null;
  },
});

export const lookupOfficialDomains = internalQuery({
  args: { organizations: v.array(v.string()) },
  handler: async (ctx, { organizations }) => {
    const out = [];
    for (const org of organizations.slice(0, 10)) {
      const row = await ctx.db
        .query("officialDomains")
        .withIndex("by_organizationKey", (q) => q.eq("organizationKey", org.trim().toLowerCase()))
        .unique();
      if (row && row.reviewed) {
        const source = await ctx.db.query("sources").withIndex("by_sourceId", (q) => q.eq("sourceId", row.sourceId)).unique();
        out.push({ organization: row.organization, domains: row.domains, sourceId: row.sourceId, sourceKind: source?.kind ?? "unknown", sourceTitle: source?.title ?? null });
      }
    }
    return out;
  },
});
