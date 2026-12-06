import type { PublicUser } from "@aiodeploy/shared";
import type { User } from "../db/schema.ts";

export function toPublicUser(user: User): PublicUser {
  return {
    id: user.id,
    username: user.username,
    role: user.role,
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt,
    twoFactorEnabled: user.totpEnabledAt !== null,
  };
}
