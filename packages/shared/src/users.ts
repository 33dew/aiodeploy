import { z } from "zod";
import { type PublicUser, passwordSchema, usernameSchema } from "./schemas.ts";

export const APP_PERMISSIONS = ["view", "console", "files", "deploy", "settings"] as const;
export type AppPermission = (typeof APP_PERMISSIONS)[number];

export const INVITE_ROLES = ["admin", "member"] as const;
export type InviteRole = (typeof INVITE_ROLES)[number];

export const INVITE_LIFETIMES = [1, 48, 168] as const;

const permissionListSchema = z.array(z.enum(APP_PERMISSIONS)).max(APP_PERMISSIONS.length);

export const appPermissionsSchema = z
  .record(z.uuid(), permissionListSchema)
  .refine((value) => Object.keys(value).length <= 1000, "Too many apps");

export const createInviteSchema = z.object({
  role: z.enum(INVITE_ROLES),
  expiresInHours: z
    .number()
    .int()
    .refine((value) => (INVITE_LIFETIMES as readonly number[]).includes(value), "Pick a lifetime"),
  permissions: appPermissionsSchema.default({}),
});

export const acceptInviteSchema = z.object({
  username: usernameSchema,
  password: passwordSchema,
});

export const updateUserSchema = z.object({ role: z.enum(INVITE_ROLES) });

export const replacePermissionsSchema = z.object({ permissions: appPermissionsSchema });

export const totpCodeSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/[\s-]/g, ""))
  .pipe(z.string().min(6, "Enter the code").max(16, "Code is too long"));

export const loginTwoFactorSchema = z.object({
  ticket: z.string().min(1).max(128),
  code: totpCodeSchema,
});

export const enableTwoFactorSchema = z.object({ code: totpCodeSchema });

export const confirmPasswordSchema = z.object({
  password: z.string().min(1, "Password is required").max(256),
});

export type CreateInviteInput = z.input<typeof createInviteSchema>;
export type AcceptInviteInput = z.infer<typeof acceptInviteSchema>;
export type AppPermissions = z.infer<typeof appPermissionsSchema>;

export type UserListItem = PublicUser & {
  apps: { granted: number; total: number } | "all";
  current: boolean;
};

export type PendingInvite = {
  id: string;
  role: InviteRole;
  token: string;
  createdBy: string | null;
  createdAt: number;
  expiresAt: number;
  appCount: number;
};

export type UsersResponse = { users: UserListItem[]; invites: PendingInvite[] };
export type InviteResponse = { invite: PendingInvite };

export type InviteInfo = {
  role: InviteRole;
  invitedBy: string | null;
  expiresAt: number;
};

export type InviteInfoResponse = { invite: InviteInfo };

export type UserPermissionRow = {
  id: string;
  name: string;
  status: string;
  permissions: AppPermission[];
};

export type UserPermissionsResponse = { apps: UserPermissionRow[] };

export type LoginResponse =
  | { user: PublicUser; twoFactorRequired?: undefined; ticket?: undefined }
  | { twoFactorRequired: true; ticket: string; user?: undefined };

export type TwoFactorSetupResponse = { secret: string; otpauthUrl: string };
export type RecoveryCodesResponse = { recoveryCodes: string[] };
