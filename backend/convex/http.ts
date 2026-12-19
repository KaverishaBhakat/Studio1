import { httpRouter } from "convex/server";
import { ConvexError } from "convex/values";
import { env, httpAction } from "./_generated/server";
import type { ActionCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { verify } from "./lib/hmac";

type Kind = "query" | "mutation" | "action";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ref = any;

/**
 * Allowlist of internal functions FastAPI may call. Anything not listed is
 * rejected. Ops that act for a user take a `userId` that FastAPI resolved by
 * verifying the user's Convex Auth token, never one sent by a client.
 */
const OPS: Record<string, [Kind, Ref]> = {
  "scans.createForUser": ["mutation", internal.scans.createForUser],
  "scans.generateUploadUrl": ["mutation", internal.scans.generateUploadUrl],
  "scans.listForUser": ["query", internal.scans.listForUser],
  "scans.getForUser": ["query", internal.scans.getForUser],
  "scans.findingsForUser": ["query", internal.scans.findingsForUser],
  "scans.eventsForUser": ["query", internal.scans.eventsForUser],
  "scans.reportForUser": ["query", internal.scans.reportForUser],
  "scans.removeForUser": ["mutation", internal.scans.removeForUser],
  "patterns.exactMatch": ["query", internal.patterns.exactMatch],
  "patterns.vectorSearch": ["action", internal.patterns.vectorSearch],
  "patterns.upsert": ["mutation", internal.patterns.upsert],
  "patterns.upsertSource": ["mutation", internal.patterns.upsertSource],
  "patterns.listNeedingEmbedding": ["query", internal.patterns.listNeedingEmbedding],
  "patterns.setEmbedding": ["mutation", internal.patterns.setEmbedding],
  "patterns.stats": ["query", internal.patterns.stats],
  "patterns.upsertOfficialDomains": ["mutation", internal.patterns.upsertOfficialDomains],
  "patterns.lookupOfficialDomains": ["query", internal.patterns.lookupOfficialDomains],
  "threats.lookup": ["query", internal.threats.lookup],
  "threats.feed": ["query", internal.threats.feed],
  "threats.propose": ["mutation", internal.threats.propose],
  "threats.reviewForUser": ["mutation", internal.threats.reviewForUser],
  "threats.seedApprovedSynthetic": ["mutation", internal.threats.seedApprovedSynthetic],
  "threats.cacheGet": ["query", internal.threats.cacheGet],
  "threats.cachePut": ["mutation", internal.threats.cachePut],
  "extension.createSession": ["mutation", internal.extension.createSession],
  "extension.checkSession": ["query", internal.extension.checkSession],
  "extension.revokeForUser": ["mutation", internal.extension.revokeForUser],
  "extension.createPairingCode": ["mutation", internal.extension.createPairingCode],
  "extension.consumePairingCode": ["mutation", internal.extension.consumePairingCode],
  "incidents.createForUser": ["mutation", internal.incidents.createForUser],
  "incidents.getForUser": ["query", internal.incidents.getForUser],
  "incidents.updateForUser": ["mutation", internal.incidents.updateForUser],
  "incidents.removeForUser": ["mutation", internal.incidents.removeForUser],
  "campaigns.recordScan": ["mutation", internal.campaigns.recordScan],
  "campaigns.listInternal": ["query", internal.campaigns.listInternal],
  "campaigns.getInternal": ["query", internal.campaigns.getInternal],
  "campaigns.graphForUser": ["query", internal.campaigns.graphForUser],
  "campaigns.forScan": ["query", internal.campaigns.forScan],
  "campaigns.reviewEdgeForUser": ["mutation", internal.campaigns.reviewEdgeForUser],
  "campaigns.seedPatternLink": ["mutation", internal.campaigns.seedPatternLink],
  "users.getRole": ["query", internal.users.getRole],
  // Lets the API start a job itself when Convex cannot reach it (cloud Convex + local API).
  "scans.jobPayload": ["query", internal.scans.jobPayload],
};

/** Job-lifecycle callbacks accepted on /internal/events. */
const EVENT_OPS: Record<string, [Kind, Ref]> = {
  "scans.heartbeat": ["mutation", internal.scans.heartbeat],
  "scans.recordEvent": ["mutation", internal.scans.recordEvent],
  "scans.complete": ["mutation", internal.scans.complete],
  "scans.fail": ["mutation", internal.scans.fail],
};

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

async function authenticate(ctx: ActionCtx, request: Request, body: string): Promise<Response | null> {
  const ts = request.headers.get("x-fraudx-timestamp") ?? "";
  const nonce = request.headers.get("x-fraudx-nonce") ?? "";
  const sig = request.headers.get("x-fraudx-signature") ?? "";
  const maxAge = Number(env.INTERNAL_REQUEST_MAX_AGE_SECONDS ?? "300") || 300;
  const now = Math.floor(Date.now() / 1000);
  if (!/^\d{9,12}$/.test(ts) || !/^[0-9a-f]{32}$/.test(nonce)) return json(401, { ok: false, error: { code: "BAD_SIGNATURE_HEADERS" } });
  if (Math.abs(now - Number(ts)) > maxAge) return json(401, { ok: false, error: { code: "EXPIRED_REQUEST" } });
  if (!(await verify(env.INTERNAL_SIGNING_SECRET, ts, nonce, body, sig))) return json(401, { ok: false, error: { code: "BAD_SIGNATURE" } });
  const fresh = await ctx.runMutation(internal.jobs.consumeNonce, { nonce, expiresAt: (Number(ts) + maxAge * 2) * 1000 });
  if (!fresh) return json(409, { ok: false, error: { code: "REPLAYED_REQUEST" } });
  return null;
}

function handler(ops: Record<string, [Kind, Ref]>) {
  return httpAction(async (ctx, request) => {
    const body = await request.text();
    if (body.length > 1_000_000) return json(413, { ok: false, error: { code: "PAYLOAD_TOO_LARGE" } });
    const rejected = await authenticate(ctx, request, body);
    if (rejected) return rejected;
    let parsed: { op?: string; args?: Record<string, unknown> };
    try {
      parsed = JSON.parse(body);
    } catch {
      return json(400, { ok: false, error: { code: "BAD_JSON" } });
    }
    const entry = parsed.op ? ops[parsed.op] : undefined;
    if (!entry) return json(404, { ok: false, error: { code: "UNKNOWN_OP" } });
    const [kind, ref] = entry;
    const args = parsed.args ?? {};
    try {
      const result =
        kind === "query" ? await ctx.runQuery(ref, args) : kind === "mutation" ? await ctx.runMutation(ref, args) : await ctx.runAction(ref, args);
      return json(200, { ok: true, result: result ?? null });
    } catch (e) {
      if (e instanceof ConvexError) {
        const data = typeof e.data === "object" && e.data !== null ? e.data : { code: String(e.data) };
        const code = (data as { code?: string }).code ?? "ERROR";
        const status = code === "NOT_FOUND" ? 404 : code === "FORBIDDEN" ? 403 : code === "UNAUTHENTICATED" ? 401 : code === "RATE_LIMITED" ? 429 : 400;
        return json(status, { ok: false, error: data });
      }
      // Argument validation failures and unexpected errors: no internals leaked.
      const msg = e instanceof Error ? e.message : "";
      if (msg.includes("ArgumentValidationError") || msg.includes("Value does not match validator"))
        return json(400, { ok: false, error: { code: "INVALID_ARGUMENTS" } });
      console.error("internal op failed", parsed.op, msg.slice(0, 300));
      return json(500, { ok: false, error: { code: "INTERNAL_ERROR" } });
    }
  });
}

const http = httpRouter();
http.route({ path: "/internal/call", method: "POST", handler: handler(OPS) });
http.route({ path: "/internal/events", method: "POST", handler: handler(EVENT_OPS) });
export default http;
