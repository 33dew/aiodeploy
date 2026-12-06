import type { LoginInput, LoginResponse, PublicUser } from "@aiodeploy/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { AuthLayout } from "@/components/auth-layout";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { Checkbox, TextField } from "@/components/ui/field";
import { ApiError, api } from "@/lib/api";
import { errorMessage, fieldErrors } from "@/lib/form-errors";
import { meQuery } from "@/lib/queries";

export function LoginPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [form, setForm] = useState({ username: "", password: "", remember: true });
  const [ticket, setTicket] = useState<string | null>(null);

  async function finish(user: PublicUser) {
    queryClient.setQueryData(meQuery.queryKey, user);
    await navigate({ to: "/" });
  }

  const login = useMutation({
    mutationFn: (input: LoginInput) =>
      api<LoginResponse>("/auth/login", { method: "POST", body: input }),
    onSuccess: async (result) => {
      if (result.twoFactorRequired) {
        setTicket(result.ticket);
        return;
      }
      await finish(result.user);
    },
  });

  if (ticket) {
    return (
      <TwoFactorStep
        ticket={ticket}
        onDone={finish}
        onRestart={() => {
          setTicket(null);
          setForm({ ...form, password: "" });
          login.reset();
        }}
      />
    );
  }

  const errors = fieldErrors(login.error);
  const message = errorMessage(login.error);

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    login.mutate(form);
  }

  return (
    <AuthLayout step="Sign in" title="Welcome back" description="Sign in to manage your server.">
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
        <TextField
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })}
          error={errors.password}
        />
        <Checkbox
          label="Keep me signed in for 30 days"
          checked={form.remember}
          onChange={(remember) => setForm({ ...form, remember })}
        />
        <Button type="submit" variant="pri" size="lg" className="w-full" disabled={login.isPending}>
          {login.isPending ? "Signing in…" : "Sign in"}
        </Button>
      </form>
      {message ? <Callout tone="err">{message}</Callout> : null}
    </AuthLayout>
  );
}

function TwoFactorStep({
  ticket,
  onDone,
  onRestart,
}: {
  ticket: string;
  onDone: (user: PublicUser) => Promise<void>;
  onRestart: () => void;
}) {
  const [code, setCode] = useState("");
  const [recovery, setRecovery] = useState(false);
  const verify = useMutation({
    mutationFn: (value: string) =>
      api<LoginResponse>("/auth/login/2fa", { method: "POST", body: { ticket, code: value } }),
    onSuccess: async (result) => {
      if (result.user) {
        await onDone(result.user);
      }
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === "login_expired") {
        onRestart();
      }
      setCode("");
    },
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (code.trim()) {
      verify.mutate(code);
    }
  }

  return (
    <AuthLayout
      step="Two-factor authentication"
      title="Enter your code"
      description={
        recovery
          ? "Use one of the recovery codes you saved when you turned on two-factor authentication."
          : "Open your authenticator app and enter the 6-digit code for aiodeploy."
      }
    >
      <form onSubmit={onSubmit} className="flex flex-col gap-3.5" noValidate>
        <TextField
          key={recovery ? "recovery" : "totp"}
          label={recovery ? "Recovery code" : "Code"}
          name="code"
          autoComplete="one-time-code"
          inputMode={recovery ? "text" : "numeric"}
          autoFocus
          mono
          placeholder={recovery ? "xxxxx-xxxxx" : "123 456"}
          value={code}
          onChange={(e) => {
            const value = e.target.value;
            setCode(value);
            if (!recovery && value.replace(/\D/g, "").length === 6 && !verify.isPending) {
              verify.mutate(value);
            }
          }}
        />
        <Button
          type="submit"
          variant="pri"
          size="lg"
          className="w-full"
          disabled={verify.isPending}
        >
          {verify.isPending ? "Checking…" : "Verify"}
        </Button>
      </form>
      {verify.isError ? <Callout tone="err">{errorMessage(verify.error)}</Callout> : null}
      <div className="flex flex-wrap justify-between gap-2" style={{ fontSize: 12.5 }}>
        <button
          type="button"
          className="link-button"
          onClick={() => {
            setRecovery(!recovery);
            setCode("");
            verify.reset();
          }}
        >
          {recovery ? "Use the authenticator app" : "Use a recovery code"}
        </button>
        <button type="button" className="link-button" onClick={onRestart}>
          Back to sign in
        </button>
      </div>
    </AuthLayout>
  );
}
