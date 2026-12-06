import type { MeResponse, SetupInput } from "@aiodeploy/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { AuthLayout } from "@/components/auth-layout";
import { PasswordStrength } from "@/components/password-strength";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { TextField } from "@/components/ui/field";
import { api } from "@/lib/api";
import { errorMessage, fieldErrors } from "@/lib/form-errors";
import { meQuery, setupStatusQuery } from "@/lib/queries";

export function SetupPage({ token }: { token: string }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [form, setForm] = useState({ token, username: "", password: "", confirm: "" });
  const [confirmError, setConfirmError] = useState<string>();

  const setup = useMutation({
    mutationFn: (input: SetupInput) => api<MeResponse>("/setup", { method: "POST", body: input }),
    onSuccess: async ({ user }) => {
      queryClient.setQueryData(meQuery.queryKey, user);
      queryClient.setQueryData(setupStatusQuery.queryKey, { needsSetup: false });
      await navigate({ to: "/" });
    },
  });

  const errors = fieldErrors(setup.error);
  const message = errorMessage(setup.error);

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (form.password !== form.confirm) {
      setConfirmError("Passwords do not match");
      return;
    }
    setConfirmError(undefined);
    setup.mutate({ token: form.token, username: form.username, password: form.password });
  }

  return (
    <AuthLayout
      step="First run"
      title="Create the owner account"
      description="This account has full access to the server and the panel."
    >
      <form onSubmit={onSubmit} className="flex flex-col gap-3.5" noValidate>
        {token ? null : (
          <TextField
            label="Setup token"
            name="token"
            autoComplete="off"
            mono
            hint="Printed in the server log on first start."
            value={form.token}
            onChange={(e) => setForm({ ...form, token: e.target.value })}
            error={errors.token}
          />
        )}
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
        <Button type="submit" variant="pri" size="lg" className="w-full" disabled={setup.isPending}>
          {setup.isPending ? "Creating account…" : "Create account & continue"}
        </Button>
      </form>
      {message ? <Callout tone="err">{message}</Callout> : null}
    </AuthLayout>
  );
}
