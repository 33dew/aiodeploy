import type { AcceptInviteInput, InviteInfoResponse, LoginResponse } from "@aiodeploy/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { AuthLayout } from "@/components/auth-layout";
import { PasswordStrength } from "@/components/password-strength";
import { Button, buttonClass } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { TextField } from "@/components/ui/field";
import { api } from "@/lib/api";
import { errorMessage, fieldErrors } from "@/lib/form-errors";
import { meQuery } from "@/lib/queries";

const ROLE_TEXT = {
  admin: "as an admin, with access to everything on this server",
  member: "as a member, with access to the apps they shared with you",
} as const;

export function InvitePage({ token }: { token: string }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [form, setForm] = useState({ username: "", password: "", confirm: "" });
  const [confirmError, setConfirmError] = useState<string>();

  const info = useQuery({
    queryKey: ["invite", token],
    queryFn: () => api<InviteInfoResponse>(`/invites/${encodeURIComponent(token)}`),
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
  });

  const accept = useMutation({
    mutationFn: (input: AcceptInviteInput) =>
      api<LoginResponse>(`/invites/${encodeURIComponent(token)}/accept`, {
        method: "POST",
        body: input,
      }),
    onSuccess: async (result) => {
      queryClient.clear();
      if (result.user) {
        queryClient.setQueryData(meQuery.queryKey, result.user);
      }
      await navigate({ to: "/" });
    },
  });

  if (info.isError) {
    return (
      <AuthLayout
        step="Invite"
        title="This link does not work"
        description={errorMessage(info.error) ?? "The invite could not be loaded."}
      >
        <span className="muted">Ask whoever invited you for a new link.</span>
        <Link to="/login" className={buttonClass({ className: "w-full" })}>
          Go to sign in
        </Link>
      </AuthLayout>
    );
  }

  if (!info.data) {
    return (
      <AuthLayout step="Invite" title="Checking your invite…" description="One moment.">
        <span className="skel" style={{ height: 38 }} />
      </AuthLayout>
    );
  }

  const invite = info.data.invite;
  const errors = fieldErrors(accept.error);
  const message = errorMessage(accept.error);

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (form.password !== form.confirm) {
      setConfirmError("Passwords do not match");
      return;
    }
    setConfirmError(undefined);
    accept.mutate({ username: form.username, password: form.password });
  }

  return (
    <AuthLayout
      step="Invite"
      title={invite.invitedBy ? `${invite.invitedBy} invited you` : "You are invited"}
      description={`Create your account to join this server ${ROLE_TEXT[invite.role]}.`}
    >
      <form onSubmit={onSubmit} className="flex flex-col gap-3.5" noValidate>
        <TextField
          label="Username"
          name="username"
          autoComplete="username"
          autoFocus
          value={form.username}
          onChange={(e) => setForm({ ...form, username: e.target.value })}
          error={errors.username}
        />
        <div className="flex flex-col gap-1.5">
          <TextField
            label="Password"
            name="password"
            type="password"
            autoComplete="new-password"
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            error={errors.password}
          />
          <PasswordStrength password={form.password} />
        </div>
        <TextField
          label="Repeat password"
          name="confirm"
          type="password"
          autoComplete="new-password"
          value={form.confirm}
          onChange={(e) => setForm({ ...form, confirm: e.target.value })}
          error={confirmError}
        />
        <Button
          type="submit"
          variant="pri"
          size="lg"
          className="w-full"
          disabled={accept.isPending}
        >
          {accept.isPending ? "Creating account…" : "Create account"}
        </Button>
      </form>
      {message && Object.keys(errors).length === 0 ? <Callout tone="err">{message}</Callout> : null}
      <span className="faint" style={{ fontSize: 12 }}>
        Link valid until {new Date(invite.expiresAt).toLocaleString()}. You can turn on two-factor
        authentication on your Account page afterwards.
      </span>
    </AuthLayout>
  );
}
