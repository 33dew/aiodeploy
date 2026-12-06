import type { AuditEvent } from "@aiodeploy/shared";
import {
  Box,
  Globe,
  KeyRound,
  LogIn,
  LogOut,
  type LucideIcon,
  Pencil,
  Play,
  Rocket,
  RotateCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Square,
  Trash2,
  Upload,
} from "lucide-react";
import type { Tone } from "@/components/ui/badge";

export type ActivityView = { text: string; icon: LucideIcon; tone: Tone };

export function describeEvent(event: AuditEvent): ActivityView {
  const who = event.username ?? "Someone";
  const target = event.target ?? "an app";
  switch (event.action) {
    case "setup.completed":
      return { text: `Panel set up by ${who}`, icon: Rocket, tone: "ac" };
    case "auth.login":
      return { text: `${who} signed in`, icon: LogIn, tone: "run" };
    case "auth.logout":
      return { text: `${who} signed out`, icon: LogOut, tone: "stop" };
    case "auth.login_failed": {
      const attempted = typeof event.meta?.username === "string" ? event.meta.username : who;
      return { text: `Failed sign-in for ${attempted}`, icon: ShieldAlert, tone: "err" };
    }
    case "auth.password_changed":
      return { text: `${who} changed their password`, icon: KeyRound, tone: "ac" };
    case "auth.session_revoked":
      return { text: `${who} revoked a session`, icon: Smartphone, tone: "stop" };
    case "auth.sessions_revoked":
      return { text: `${who} signed out other sessions`, icon: ShieldCheck, tone: "stop" };
    case "app.created":
      return { text: `${who} created ${target}`, icon: Box, tone: "ac" };
    case "app.deleted":
      return { text: `${who} deleted ${target}`, icon: Trash2, tone: "err" };
    case "app.start":
      return { text: `${who} started ${target}`, icon: Play, tone: "run" };
    case "app.stop":
      return { text: `${who} stopped ${target}`, icon: Square, tone: "stop" };
    case "app.restart":
      return { text: `${who} restarted ${target}`, icon: RotateCw, tone: "dep" };
    case "app.redeploy":
      return { text: `${who} redeployed ${target}`, icon: Upload, tone: "dep" };
    case "app.updated":
      return { text: `${who} changed settings of ${target}`, icon: Pencil, tone: "ac" };
    case "app.source_updated":
      return { text: `${who} changed the source of ${target}`, icon: Upload, tone: "ac" };
    case "app.rollback":
      return { text: `${who} rolled back ${target}`, icon: RotateCw, tone: "dep" };
    case "app.file_written":
    case "app.file_uploaded":
    case "app.file_renamed":
    case "app.file_extracted": {
      const file = typeof event.meta?.path === "string" ? event.meta.path : "a file";
      return { text: `${who} edited ${file} in ${target}`, icon: Pencil, tone: "stop" };
    }
    case "app.files_deleted":
      return { text: `${who} deleted files in ${target}`, icon: Trash2, tone: "stop" };
    case "domain.added": {
      const app = typeof event.meta?.app === "string" ? ` to ${event.meta.app}` : "";
      return { text: `${who} added ${target}${app}`, icon: Globe, tone: "ac" };
    }
    case "domain.removed":
      return { text: `${who} removed ${target}`, icon: Globe, tone: "stop" };
    case "app.env_updated":
      return { text: `${who} updated environment of ${target}`, icon: KeyRound, tone: "ac" };
    default:
      return { text: `${who}: ${event.action}`, icon: ShieldCheck, tone: "stop" };
  }
}
