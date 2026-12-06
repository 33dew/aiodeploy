import type { LoginInput, MeResponse } from "@aiodeploy/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { AuthLayout } from "@/components/auth-layout";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { Checkbox, TextField } from "@/components/ui/field";
import { api } from "@/lib/api";
import { errorMessage, fieldErrors } from "@/lib/form-errors";
import { meQuery } from "@/lib/queries";

export function LoginPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [form, setForm] = useState({ username: "", password: "", remember: true });

  const login = useMutation({
    mutationFn: (input: LoginInput) =>
      api<MeResponse>("/auth/login", { method: "POST", body: input }),
    onSuccess: async ({ user }) => {
      queryClient.setQueryData(meQuery.queryKey, user);
      await navigate({ to: "/" });
    },
  });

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
