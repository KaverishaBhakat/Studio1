/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as auth from "../auth.js";
import type * as campaigns from "../campaigns.js";
import type * as crons from "../crons.js";
import type * as extension from "../extension.js";
import type * as http from "../http.js";
import type * as incidents from "../incidents.js";
import type * as jobs from "../jobs.js";
import type * as lib_authz from "../lib/authz.js";
import type * as lib_hmac from "../lib/hmac.js";
import type * as lib_profile from "../lib/profile.js";
import type * as lib_rateLimit from "../lib/rateLimit.js";
import type * as patterns from "../patterns.js";
import type * as scans from "../scans.js";
import type * as threats from "../threats.js";
import type * as users from "../users.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  auth: typeof auth;
  campaigns: typeof campaigns;
  crons: typeof crons;
  extension: typeof extension;
  http: typeof http;
  incidents: typeof incidents;
  jobs: typeof jobs;
  "lib/authz": typeof lib_authz;
  "lib/hmac": typeof lib_hmac;
  "lib/profile": typeof lib_profile;
  "lib/rateLimit": typeof lib_rateLimit;
  patterns: typeof patterns;
  scans: typeof scans;
  threats: typeof threats;
  users: typeof users;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  auth: import("@convex-dev/auth/_generated/component.js").ComponentApi<"auth">;
  authPassword: import("@convex-dev/auth/components/password/_generated/component.js").ComponentApi<"authPassword">;
  authUsername: import("@convex-dev/auth/components/username/_generated/component.js").ComponentApi<"authUsername">;
};
