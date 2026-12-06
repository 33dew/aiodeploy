import { z } from "zod";
import { ROLES } from "./constants.ts";

export const roleSchema = z.enum(ROLES);

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, "Username must be at least 3 characters")
  .max(32, "Username must be at most 32 characters")
  .regex(/^[a-z0-9_-]+$/, 'Only letters, digits, "-" and "_" are allowed');

export const passwordSchema = z
  .string()
  .min(10, "Password must be at least 10 characters")
  .max(256, "Password is too long");

export const loginSchema = z.object({
  username: usernameSchema,
  password: z.string().min(1, "Password is required").max(256),
  remember: z.boolean().default(true),
});

export const setupSchema = z.object({
  token: z.string().min(1),
  username: usernameSchema,
  password: passwordSchema,
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required").max(256),
  newPassword: passwordSchema,
});

export const publicUserSchema = z.object({
  id: z.string(),
  username: z.string(),
  role: roleSchema,
  createdAt: z.number(),
  lastLoginAt: z.number().nullable(),
  twoFactorEnabled: z.boolean(),
});

export type Role = z.infer<typeof roleSchema>;
export type LoginInput = z.input<typeof loginSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type SetupInput = z.infer<typeof setupSchema>;
export type PublicUser = z.infer<typeof publicUserSchema>;
