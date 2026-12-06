import { z } from "zod";

export const BACKUP_STATUSES = ["running", "succeeded", "failed"] as const;
export type BackupStatus = (typeof BACKUP_STATUSES)[number];

export const BACKUP_TRIGGERS = ["manual", "scheduled", "pre-restore"] as const;
export type BackupTrigger = (typeof BACKUP_TRIGGERS)[number];

export const BACKUP_SCHEDULES = ["off", "daily"] as const;
export type BackupSchedule = (typeof BACKUP_SCHEDULES)[number];

export const backupSettingsSchema = z.object({
  schedule: z.enum(BACKUP_SCHEDULES),
  hour: z.number().int().min(0).max(23),
  keep: z.number().int().min(1).max(90),
});

export type BackupSettings = z.infer<typeof backupSettingsSchema>;

export type DatabaseBackup = {
  id: string;
  fileName: string;
  sizeBytes: number | null;
  status: BackupStatus;
  trigger: BackupTrigger;
  error: string | null;
  createdBy: string | null;
  createdAt: number;
  finishedAt: number | null;
};

export type BackupActivity = "backup" | "restore" | null;

export type BackupsResponse = {
  backups: DatabaseBackup[];
  settings: BackupSettings;
  activity: BackupActivity;
  nextRunAt: number | null;
};

export type BackupResponse = { backup: DatabaseBackup };
