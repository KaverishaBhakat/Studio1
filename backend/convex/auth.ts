import { setupConvexAuth } from "@convex-dev/auth/server";
import { setupUsernamePassword } from "@convex-dev/auth/methods/username-password/server";
import { v } from "convex/values";
import { api, components, internal } from "./_generated/api";
import { mutation } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { normalizeEmail, normalizeName } from "./lib/profile";

const auth = setupConvexAuth({ component: components.auth });
export const { signOut, refreshSession, isAuthenticated } = auth;

// Convex Auth's username + password method: Argon2id hashing, rate limits, username rules.
// The app signs up and signs in through the wrappers below; these stay exported because the
// wrappers call them as nested mutations (and existing tooling/tests use them directly).
export const { signUpWithUsernamePassword, signInWithUsernamePassword, changePassword } =
  setupUsernamePassword(auth, {
    component: components.authPassword,
    usernameComponent: components.authUsername,
  }).attachUserCallbacks({ createUser: internal.users.createUserPassword });

type UserError = { status: "error"; userError: { error: string; retryAfterMs?: number } };
type AuthResult = { status: "complete"; tokens: { userId: string; [k: string]: unknown } } | UserError;
const fail = (error: string): UserError => ({ status: "error", userError: { error } });

/**
 * Sign up with full name, username, email and password.
 *
 * The email is checked (format, not already used) before the account is created, and the
 * profile is written in the same transaction, so an account never exists without its email.
 * The email address is not verified by a link (no email provider is configured).
 */
export const signUp = mutation({
  args: { name: v.string(), username: v.string(), email: v.string(), password: v.string() },
  handler: async (ctx, args): Promise<AuthResult> => {
    const name = normalizeName(args.name);
    if (!name) return fail("INVALID_NAME");
    const email = normalizeEmail(args.email);
    if (!email) return fail("INVALID_EMAIL");
    const taken = await ctx.db.query("users").withIndex("by_email", (q) => q.eq("email", email)).first();
    if (taken) return fail("EMAIL_TAKEN");

    const result: AuthResult = await ctx.runMutation(api.auth.signUpWithUsernamePassword, { username: args.username, password: args.password });
    if (result.status !== "complete") return result;
    await ctx.db.patch("users", result.tokens.userId as Id<"users">, { name, email, username: args.username });
    return result;
  },
});

/**
 * Sign in with a username or an email address, plus password.
 *
 * Unknown usernames and emails return INVALID_CREDENTIALS, the same as a wrong password, so the
 * form never reveals which accounts exist. Password attempts stay rate-limited by Convex Auth.
 */
export const signIn = mutation({
  args: { identifier: v.string(), password: v.string() },
  handler: async (ctx, { identifier, password }): Promise<AuthResult> => {
    let username = identifier.trim();
    if (username.includes("@")) {
      const email = normalizeEmail(username);
      const user = email ? await ctx.db.query("users").withIndex("by_email", (q) => q.eq("email", email)).first() : null;
      const stored = user ? await ctx.runQuery(components.authUsername.public.getUsername, { userId: user._id }) : null;
      if (!stored) return fail("INVALID_CREDENTIALS");
      username = stored;
    }
    const result: AuthResult = await ctx.runMutation(api.auth.signInWithUsernamePassword, { username, password });
    if (result.status === "error" && result.userError.error === "USER_NOT_FOUND") return fail("INVALID_CREDENTIALS");
    return result;
  },
});
