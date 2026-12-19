import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const EMBEDDING_DIMENSIONS = 768;

export const vInputType = v.union(
  v.literal("text"),
  v.literal("sms"),
  v.literal("whatsapp"),
  v.literal("email"),
  v.literal("url"),
  v.literal("screenshot"),
  v.literal("qr"),
  v.literal("job_offer"),
  v.literal("recruitment"),
  v.literal("financial_request"),
  v.literal("phishing"),
);

export const vScanStatus = v.union(
  v.literal("queued"),
  v.literal("extracting"),
  v.literal("investigating"),
  v.literal("synthesizing"),
  v.literal("completed"),
  v.literal("partial"),
  v.literal("failed"),
);

export const vRole = v.union(v.literal("user"), v.literal("reviewer"), v.literal("admin"));

export const vVerification = v.union(
  v.literal("observed"),
  v.literal("verified"),
  v.literal("unknown"),
);

export const vReputationVerdict = v.union(
  v.literal("VERIFIED_MALICIOUS"),
  v.literal("SUSPICIOUS"),
  v.literal("NO_THREAT_DETECTED"),
  v.literal("UNKNOWN"),
);

export const vEdgeType = v.union(
  v.literal("REPORT_HAS_DOMAIN"),
  v.literal("PATTERN_SIMILAR_TO"),
  v.literal("REPORT_MATCHES_PATTERN"),
  v.literal("PATTERN_IN_CAMPAIGN"),
  v.literal("REPORT_RELATED_TO"),
  v.literal("REPORT_IN_CAMPAIGN"),
);

export const vEntityKind = v.union(
  v.literal("domain"),
  v.literal("pattern"),
  v.literal("report"),
  v.literal("campaign"),
  v.literal("organization"),
  v.literal("category"),
);

export default defineSchema({
  users: defineTable({
    username: v.optional(v.string()),
    name: v.optional(v.string()),
    /** Lower-cased. Unique (enforced in auth:signUp / users:updateProfile). Not yet verified by email link. */
    email: v.optional(v.string()),
    role: vRole,
    preferredLanguage: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_email", ["email"]),

  scans: defineTable({
    ownerId: v.id("users"),
    inputType: vInputType,
    // Only the output of the privacy gateway is stored. Raw input never reaches Convex.
    redactedInput: v.string(),
    imageStorageId: v.optional(v.id("_storage")),
    imageExpiresAt: v.optional(v.number()),
    qr: v.optional(v.any()),
    language: v.string(),
    consent: v.object({
      externalAi: v.boolean(),
      externalImage: v.boolean(),
      reputationLookup: v.boolean(),
    }),
    privacy: v.object({
      detectedTypes: v.array(v.string()),
      redactedCount: v.number(),
      limitations: v.array(v.string()),
    }),
    claimedOrganization: v.optional(v.string()),
    senderDomain: v.optional(v.string()),
    status: vScanStatus,
    attempt: v.number(),
    heartbeatAt: v.optional(v.number()),
    nextEventSeq: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
    completedAt: v.optional(v.number()),
    riskScore: v.optional(v.union(v.number(), v.null())),
    riskBand: v.optional(v.string()),
    coverage: v.optional(v.number()),
    reportId: v.optional(v.id("reports")),
    retentionExpiresAt: v.number(),
    error: v.optional(v.string()),
    source: v.optional(v.union(v.literal("dashboard"), v.literal("extension"), v.literal("api"))),
  })
    .index("by_owner_created", ["ownerId", "createdAt"])
    .index("by_status_heartbeat", ["status", "heartbeatAt"])
    .index("by_retention", ["retentionExpiresAt"])
    .index("by_image_expiry", ["imageExpiresAt"]),

  findings: defineTable({
    scanId: v.id("scans"),
    ownerId: v.id("users"),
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
    attempt: v.number(),
  })
    .index("by_scan", ["scanId"])
    .index("by_scan_findingId", ["scanId", "findingId"]),

  events: defineTable({
    scanId: v.id("scans"),
    ownerId: v.id("users"),
    seq: v.number(),
    attempt: v.number(),
    eventKey: v.string(),
    type: v.string(),
    data: v.optional(v.any()),
    createdAt: v.number(),
  })
    .index("by_scan_seq", ["scanId", "seq"])
    .index("by_scan_eventKey", ["scanId", "eventKey"]),

  scamPatterns: defineTable({
    patternKey: v.string(),
    title: v.string(),
    text: v.string(),
    category: v.string(),
    language: v.string(),
    sourceId: v.string(),
    verified: v.boolean(),
    synthetic: v.boolean(),
    campaignKey: v.optional(v.string()),
    indicators: v.object({
      domains: v.array(v.string()),
      keywords: v.array(v.string()),
    }),
    embedding: v.optional(v.array(v.float64())),
    embeddingVersion: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_patternKey", ["patternKey"])
    .index("by_category_verified", ["category", "verified"])
    .index("by_verified", ["verified"])
    .vectorIndex("by_embedding", {
      vectorField: "embedding",
      dimensions: EMBEDDING_DIMENSIONS,
      filterFields: ["verified", "category"],
    }),

  sources: defineTable({
    sourceId: v.string(),
    kind: v.union(v.literal("synthetic"), v.literal("provider"), v.literal("reviewed_report"), v.literal("public_reference")),
    title: v.string(),
    url: v.optional(v.string()),
    publisher: v.optional(v.string()),
    observedAt: v.number(),
    notes: v.optional(v.string()),
  }).index("by_sourceId", ["sourceId"]),

  // Reviewed official-domain references used by identity consistency analysis.
  officialDomains: defineTable({
    organization: v.string(),
    organizationKey: v.string(),
    domains: v.array(v.string()),
    sourceId: v.string(),
    reviewed: v.boolean(),
  }).index("by_organizationKey", ["organizationKey"]),

  entities: defineTable({
    kind: vEntityKind,
    key: v.string(),
    label: v.string(),
    // Public entities may appear in shared graphs. Report entities never are public.
    public: v.boolean(),
    refId: v.optional(v.string()),
    ownerId: v.optional(v.id("users")),
    attributes: v.optional(v.object({
      financialSignals: v.array(v.string()),
      category: v.union(v.string(), v.null()),
    })),
    createdAt: v.number(),
  }).index("by_kind_key", ["kind", "key"]),

  edges: defineTable({
    sourceId: v.id("entities"),
    targetId: v.id("entities"),
    type: vEdgeType,
    basis: v.union(v.literal("exact"), v.literal("inferred"), v.literal("reviewed")),
    strength: v.union(v.literal("strong"), v.literal("weak")),
    similarity: v.optional(v.number()),
    signals: v.array(v.string()),
    evidenceIds: v.array(v.string()),
    reviewedBy: v.optional(v.id("users")),
    removed: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_source", ["sourceId"])
    .index("by_target", ["targetId"])
    .index("by_source_target_type", ["sourceId", "targetId", "type"]),

  campaigns: defineTable({
    campaignKey: v.string(),
    name: v.string(),
    entityId: v.id("entities"),
    memberEntityIds: v.array(v.id("entities")),
    categories: v.array(v.string()),
    status: v.union(v.literal("active"), v.literal("dissolved")),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_campaignKey", ["campaignKey"]),

  reports: defineTable({
    scanId: v.id("scans"),
    ownerId: v.id("users"),
    attempt: v.number(),
    report: v.any(),
    createdAt: v.number(),
  }).index("by_scan", ["scanId"]),

  reviews: defineTable({
    targetType: v.union(v.literal("threatIndicator"), v.literal("edge"), v.literal("pattern")),
    targetId: v.string(),
    reviewerId: v.id("users"),
    decision: v.union(v.literal("approve"), v.literal("reject"), v.literal("revoke"), v.literal("remove")),
    notes: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_target", ["targetType", "targetId"]),

  threatIndicators: defineTable({
    indicatorId: v.string(),
    target: v.string(),
    scope: v.union(v.literal("domain"), v.literal("url")),
    verdict: vReputationVerdict,
    source: v.string(),
    evidenceRefs: v.array(v.string()),
    createdAt: v.number(),
    expiresAt: v.number(),
    policyVersion: v.string(),
    reviewStatus: v.union(v.literal("pending"), v.literal("approved"), v.literal("rejected"), v.literal("revoked")),
    synthetic: v.boolean(),
    addedVersion: v.optional(v.number()),
    revokedVersion: v.optional(v.number()),
  })
    .index("by_indicatorId", ["indicatorId"])
    .index("by_target", ["target"])
    .index("by_expiry", ["expiresAt"])
    .index("by_addedVersion", ["addedVersion"])
    .index("by_revokedVersion", ["revokedVersion"])
    .index("by_reviewStatus", ["reviewStatus"]),

  threatFeedVersions: defineTable({
    version: v.number(),
    change: v.union(v.literal("add"), v.literal("revoke")),
    indicatorId: v.string(),
    createdAt: v.number(),
  }).index("by_version", ["version"]),

  // Short-lived cache of provider verdicts, so FastAPI keeps no state of its own.
  reputationCache: defineTable({
    key: v.string(),
    verdict: vReputationVerdict,
    sources: v.array(v.any()),
    checkedAt: v.number(),
    expiresAt: v.number(),
  })
    .index("by_key", ["key"])
    .index("by_expiry", ["expiresAt"]),

  incidents: defineTable({
    ownerId: v.id("users"),
    scanId: v.optional(v.id("scans")),
    scenarios: v.array(v.string()),
    language: v.string(),
    timeline: v.array(v.object({ at: v.number(), description: v.string() })),
    plan: v.any(),
    // Checklist step keys the user marked done (NOXIS Recovery).
    completedSteps: v.optional(v.array(v.string())),
    status: v.union(v.literal("open"), v.literal("resolved")),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_owner", ["ownerId", "createdAt"]),

  deviceSessions: defineTable({
    sessionId: v.string(),
    ownerId: v.id("users"),
    scopes: v.array(v.string()),
    label: v.optional(v.string()),
    createdAt: v.number(),
    expiresAt: v.number(),
    revokedAt: v.optional(v.number()),
  })
    .index("by_owner_expiry", ["ownerId", "expiresAt"])
    .index("by_sessionId", ["sessionId"])
    .index("by_expiry", ["expiresAt"]),

  // One-time extension pairing codes. Only a SHA-256 hash of the code is stored;
  // the code is single-use, short-lived and bound to a PKCE challenge from the extension.
  pairingCodes: defineTable({
    codeHash: v.string(),
    ownerId: v.id("users"),
    codeChallenge: v.string(),
    label: v.optional(v.string()),
    createdAt: v.number(),
    expiresAt: v.number(),
    usedAt: v.optional(v.number()),
    failedAttempts: v.number(),
  })
    .index("by_codeHash", ["codeHash"])
    .index("by_expiry", ["expiresAt"]),

  replayNonces: defineTable({
    nonce: v.string(),
    expiresAt: v.number(),
  })
    .index("by_nonce", ["nonce"])
    .index("by_expiry", ["expiresAt"]),

  rateLimits: defineTable({
    key: v.string(),
    windowStart: v.number(),
    count: v.number(),
  }).index("by_key", ["key"]),
});
