import type { ChangePasswordInput, PublicUser } from "@aiodeploy/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LogOut, Monitor, Smartphone } from "lucide-react";
import { type FormEvent, type ReactNode, useState } from "react";
import { useLogout } from "@/components/app-shell";
import { PasswordStrength } from "@/components/password-strength";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { TextField } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { SettingsRow } from "@/components/ui/settings-row";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { errorMessage, fieldErrors } from "@/lib/form-errors";
import { avatarColor, describeUserAgent, formatRelative, initials } from "@/lib/format";
import { sessionsQuery } from "@/lib/queries";
import { setThemePreference, type ThemePreference, useThemePreference } from "@/lib/theme";

const THEMES: { value: ThemePreference; label: string; preview: ReactNode }[] = [
  {
    value: "dark",
    label: "Dark",
    preview: (
      <ThemePreview bg="#0A0C0F" side="#151920" line="#2E353F" accent="#8B7CFF" border="#222831" />
    ),
  },
  {
    value: "light",
    label: "Light",
    preview: (
      <ThemePreview bg="#F5F6F8" side="#FFFFFF" line="#CFD4DB" accent="#5442E6" border="#E1E4E9" />
    ),
  },
  {
    value: "system",
    label: "System",
    preview: (
      <span
        className="block h-14 rounded-md"
        style={{
          background: "linear-gradient(90deg, #0A0C0F 50%, #F5F6F8 50%)",
          border: "1px solid #2E353F",
        }}
      />
    ),
  },
];

function ThemePreview(colors: {
  bg: string;
  side: string;
  line: string;
  accent: string;
  border: string;
}) {
  return (
    <span
      className="flex h-14 gap-1 rounded-md p-1.5"
      style={{ background: colors.bg, border: `1px solid ${colors.border}` }}
    >
      <span className="w-[18px] rounded-[3px]" style={{ background: colors.side }} />
      <span className="flex flex-1 flex-col gap-1">
        <span className="h-1.5 w-3/5 rounded-[2px]" style={{ background: colors.line }} />
        <span className="h-1.5 w-2/5 rounded-[2px]" style={{ background: colors.accent }} />
      </span>
    </span>
  );
}

function AppearanceSettings() {
  const preference = useThemePreference();
  return (
    <fieldset aria-label="Theme" className="grid grid-cols-[repeat(3,minmax(0,140px))] gap-2.5">
      {THEMES.map((theme) => (
        <label key={theme.value} className="theme-option">
          <input
            type="radio"
            name="theme"
            value={theme.value}
            className="sr-only"
            checked={preference === theme.value}
            onChange={() => setThemePreference(theme.value)}
          />
          {theme.preview}
          <span style={{ fontSize: 12.5 }}>{theme.label}</span>
        </label>
      ))}
    </fieldset>
  );
}

function PasswordSettings() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const empty = { currentPassword: "", newPassword: "", confirm: "" };
  const [form, setForm] = useState(empty);
  const [confirmError, setConfirmError] = useState<string>();

  const change = useMutation({
    mutationFn: (input: ChangePasswordInput) =>
      api<{ revokedSessions: number }>("/auth/password", { method: "POST", body: input }),
    onSuccess: ({ revokedSessions }) => {
      setForm(empty);
      void queryClient.invalidateQueries({ queryKey: sessionsQuery.queryKey });
      toast.show({
        tone: "ok",
        title: "Password updated",
        description:
          revokedSessions > 0
            ? `Signed out ${revokedSessions} other ${revokedSessions === 1 ? "session" : "sessions"}.`
            : undefined,
      });
    },
  });

  const errors = fieldErrors(change.error);
  const message = errorMessage(change.error);

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (form.newPassword !== form.confirm) {
      setConfirmError("Passwords do not match");
      return;
    }
    setConfirmError(undefined);
    change.mutate({ currentPassword: form.currentPassword, newPassword: form.newPassword });
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3.5" noValidate>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-3">
        <TextField
          label="Current"
          type="password"
          autoComplete="current-password"
          value={form.currentPassword}
          onChange={(e) => setForm({ ...form, currentPassword: e.target.value })}
          error={errors.currentPassword}
        />
        <div className="flex flex-col gap-1.5">
          <TextField
            label="New"
            type="password"
            autoComplete="new-password"
            value={form.newPassword}
            onChange={(e) => setForm({ ...form, newPassword: e.target.value })}
            error={errors.newPassword}
          />
          <PasswordStrength password={form.newPassword} />
        </div>
        <TextField
          label="Repeat new"
          type="password"
          autoComplete="new-password"
          value={form.confirm}
          onChange={(e) => setForm({ ...form, confirm: e.target.value })}
          error={confirmError}
        />
      </div>
      {message ? <Callout tone="err">{message}</Callout> : null}
      <div>
        <Button type="submit" disabled={change.isPending}>
          {change.isPending ? "Updating…" : "Update password"}
        </Button>
      </div>
    </form>
  );
}

function SessionList() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const sessions = useQuery(sessionsQuery);

  const refresh = () => queryClient.invalidateQueries({ queryKey: sessionsQuery.queryKey });

  const revoke = useMutation({
    mutationFn: (id: string) => api<void>(`/auth/sessions/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void refresh();
      toast.show({ tone: "ok", title: "Session revoked" });
    },
    onError: (error) =>
      toast.show({
        tone: "err",
        title: "Could not revoke session",
        description: errorMessage(error),
      }),
  });

  const revokeOthers = useMutation({
    mutationFn: () =>
      api<{ revokedSessions: number }>("/auth/sessions/revoke-others", { method: "POST" }),
    onSuccess: ({ revokedSessions }) => {
      void refresh();
      toast.show({
        tone: "ok",
        title:
          revokedSessions > 0
            ? `Signed out ${revokedSessions} other ${revokedSessions === 1 ? "session" : "sessions"}`
            : "No other sessions",
      });
    },
  });

  if (!sessions.data) {
    return <span className="skel" style={{ height: 48 }} />;
  }

  const others = sessions.data.sessions.filter((session) => !session.current).length;

  return (
    <div className="flex flex-col">
      {sessions.data.sessions.map((session) => {
        const device = describeUserAgent(session.userAgent);
        const Icon = device.mobile ? Smartphone : Monitor;
        return (
          <div key={session.id} className="flex items-center gap-3 border-b py-3">
            <span className="tile">
              <Icon size={16} strokeWidth={1.7} aria-hidden="true" />
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="flex flex-wrap items-center gap-2 font-medium">
                {device.label}
                {session.current ? (
                  <Badge tone="run" indicator="none" className="h-[19px]! text-[11px]!">
                    This device
                  </Badge>
                ) : null}
              </span>
              <span className="faint trunc" style={{ fontSize: 12 }}>
                {[session.ip, `signed in ${formatRelative(session.createdAt)}`]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </span>
            {session.current ? null : (
              <Button
                size="sm"
                variant="danger"
                disabled={revoke.isPending}
                onClick={() => revoke.mutate(session.id)}
              >
                Revoke
              </Button>
            )}
          </div>
        );
      })}
      <div className="pt-3">
        <Button
          size="sm"
          disabled={others === 0 || revokeOthers.isPending}
          onClick={() => revokeOthers.mutate()}
        >
          Sign out all other sessions
        </Button>
      </div>
    </div>
  );
}

export function AccountPage({ user }: { user: PublicUser }) {
  const logout = useLogout();
  return (
    <div className="flex max-w-[1080px] flex-col gap-5">
      <PageHeader
        title="Account"
        subtitle={
          <span>
            Signed in as {user.username} · <span className="capitalize">{user.role}</span>
          </span>
        }
        actions={
          <Button onClick={() => logout.mutate()} disabled={logout.isPending}>
            <LogOut strokeWidth={1.7} />
            Sign out
          </Button>
        }
      />
      <section className="card">
        <SettingsRow title="Profile">
          <div className="flex items-center gap-3.5">
            <span
              className="avatar"
              style={{
                width: 48,
                height: 48,
                fontSize: 16,
                background: avatarColor(user.username),
              }}
            >
              {initials(user.username)}
            </span>
            <span className="flex flex-col gap-0.5">
              <span className="mono font-medium" style={{ fontSize: 13 }}>
                {user.username}
              </span>
              <span className="faint" style={{ fontSize: 12 }}>
                Member since {new Date(user.createdAt).toLocaleDateString()}
              </span>
            </span>
          </div>
        </SettingsRow>
        <SettingsRow title="Appearance">
          <AppearanceSettings />
        </SettingsRow>
        <SettingsRow title="Password" description="Changing it signs out your other sessions.">
          <PasswordSettings />
        </SettingsRow>
        <SettingsRow
          title="Two-factor authentication"
          description="Required for Owners and Admins."
        >
          <div className="flex flex-wrap items-center gap-3">
            <Badge tone="stop">Not enabled</Badge>
            <span className="faint" style={{ fontSize: 12.5 }}>
              Authenticator app (TOTP) support is coming with user management.
            </span>
          </div>
        </SettingsRow>
        <SettingsRow title="Active sessions" description="Devices signed in to this panel.">
          <SessionList />
        </SettingsRow>
      </section>
    </div>
  );
}
