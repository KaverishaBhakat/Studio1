import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();
crons.interval("recover stale investigation jobs", { minutes: 1 }, internal.scans.recoverStale, {});
crons.interval("retention cleanup", { hours: 1 }, internal.scans.cleanupRetention, {});
crons.interval("expire threat indicators", { minutes: 15 }, internal.threats.expireIndicators, {});
crons.interval("expire reputation cache", { hours: 1 }, internal.threats.cacheCleanup, {});
crons.interval("expire replay nonces", { minutes: 10 }, internal.jobs.cleanupNonces, {});
crons.interval("expire extension sessions", { hours: 6 }, internal.extension.cleanupSessions, {});
crons.interval("expire pairing codes", { hours: 6 }, internal.extension.cleanupPairingCodes, {});
export default crons;
