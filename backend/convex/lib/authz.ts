import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx, MutationCtx } from "../_generated/server";

export type Role = Doc<"users">["role"];

/** The signed-in user's id. Throws when the caller has no live session. */
export async function requireUserId(ctx: Parameters<typeof getAuthUserId>[0]): Promise<Id<"users">> {
  const userId = await getAuthUserId(ctx);
  if (userId === null) throw new ConvexError({ code: "UNAUTHENTICATED" });
  return userId;
}

export async function requireRole(
  ctx: QueryCtx | MutationCtx,
  userId: Id<"users">,
  roles: Role[],
): Promise<Doc<"users">> {
  const user = await ctx.db.get("users", userId);
  if (!user || !roles.includes(user.role)) throw new ConvexError({ code: "FORBIDDEN" });
  return user;
}

/** Throws NOT_FOUND (never FORBIDDEN) so callers cannot probe other users' ids. */
export function assertOwner<T extends { ownerId: Id<"users"> }>(doc: T | null, userId: Id<"users">): T {
  if (!doc || doc.ownerId !== userId) throw new ConvexError({ code: "NOT_FOUND" });
  return doc;
}
