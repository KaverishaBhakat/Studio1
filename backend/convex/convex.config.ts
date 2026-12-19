import { defineApp } from "convex/server";
import { v } from "convex/values";
import auth from "@convex-dev/auth/convex.config.js";
import authPassword from "@convex-dev/auth/components/password/convex.config.js";
import authUsername from "@convex-dev/auth/components/username/convex.config.js";

const app = defineApp({
  env: {
    // Shared HMAC secret for Convex <-> FastAPI service calls.
    INTERNAL_SIGNING_SECRET: v.string(),
    // Base URL of the FastAPI service, e.g. http://localhost:8000.
    BACKEND_URL: v.string(),
    INTERNAL_REQUEST_MAX_AGE_SECONDS: v.optional(v.string()),
    SCAN_RETENTION_DAYS: v.optional(v.string()),
    RAW_UPLOAD_RETENTION_HOURS: v.optional(v.string()),
    MAX_SCANS_PER_HOUR: v.optional(v.string()),
  },
});

// The core must be mounted as `auth` (convexAuthProvider and getAuthUserId rely on it).
app.use(auth);
app.use(authPassword);
app.use(authUsername);

export default app;
