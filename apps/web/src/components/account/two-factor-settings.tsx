import type { PublicUser, RecoveryCodesResponse, TwoFactorSetupResponse } from "@aiodeploy/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Copy, Download, KeyRound, ShieldCheck } from "lucide-react";
import QRCode from "qrcode";
import { type FormEvent, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { Dialog } from "@/components/ui/dialog";
import { TextField } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/form-errors";
import { meQuery } from "@/lib/queries";
import { useCopy } from "@/lib/use-copy";

function QrCode({ value }: { value: string }) {
  const qr = useMemo(() => QRCode.create(value, { errorCorrectionLevel: "M" }), [value]);
  const size = qr.modules.size;
  const cell = 5;
  const path = useMemo(() => {
    let d = "";
    for (let row = 0; row < size; row++) {
      for (let col = 0; col < size; col++) {
        if (qr.modules.get(row, col)) {
          d += `M${col} ${row}h1v1h-1z`;
        }
      }
    }
    return d;
  }, [qr, size]);

  return (
    <div className="qr" role="img" aria-label="QR code for your authenticator app">
      <svg
        width={size * cell}
        height={size * cell}
        viewBox={`0 0 ${size} ${size}`}
        shapeRendering="crispEdges"
        aria-hidden="true"
      >
        <path d={path} fill="#0A0C0F" />
      </svg>
    </div>
  );
}

function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const copy = useCopy();
  const text = codes.join("\n");

  function download() {
    const url = URL.createObjectURL(new Blob([`${text}\n`], { type: "text/plain" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `aiodeploy-recovery-codes-${window.location.hostname}.txt`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex flex-col gap-3">
      <Callout tone="warn">
        Save these recovery codes somewhere safe. Each one signs you in once if you lose your phone.
        They are not shown again.
      </Callout>
      <div className="recovery-codes">
        {codes.map((code) => (
          <span key={code}>{code}</span>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => void copy(text, "Recovery codes copied")}>
          <Copy strokeWidth={1.7} />
          Copy
        </Button>
        <Button size="sm" onClick={download}>
          <Download strokeWidth={1.7} />
          Download
        </Button>
        <Button size="sm" variant="pri" onClick={onDone}>
          I saved them
        </Button>
      </div>
    </div>
  );
}

function Setup({ onEnabled }: { onEnabled: (codes: string[]) => void }) {
  const copy = useCopy();
  const [code, setCode] = useState("");
  const start = useMutation({
    mutationFn: () => api<TwoFactorSetupResponse>("/auth/2fa/setup", { method: "POST" }),
  });
  const enable = useMutation({
    mutationFn: (value: string) =>
      api<RecoveryCodesResponse>("/auth/2fa/enable", { method: "POST", body: { code: value } }),
    onSuccess: (result) => onEnabled(result.recoveryCodes),
  });

  if (!start.data) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <Badge tone="stop">Not enabled</Badge>
        <Button variant="pri" disabled={start.isPending} onClick={() => start.mutate()}>
          <ShieldCheck strokeWidth={1.7} />
          Set up two-factor authentication
        </Button>
        {start.isError ? <Callout tone="err">{errorMessage(start.error)}</Callout> : null}
      </div>
    );
  }

  const secret = start.data.secret;

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (code.trim()) {
      enable.mutate(code);
    }
  }

  return (
    <div className="flex flex-wrap items-start gap-5">
      <QrCode value={start.data.otpauthUrl} />
      <form onSubmit={onSubmit} className="flex min-w-[240px] flex-1 flex-col gap-3" noValidate>
        <ol className="muted m-0 flex flex-col gap-1 pl-4" style={{ fontSize: 12.5 }}>
          <li>Scan the code with 1Password, Aegis, Google Authenticator…</li>
          <li>Or enter this key manually:</li>
        </ol>
        <div className="copy mono" style={{ fontSize: 12 }}>
          <span className="v">{secret.match(/.{1,4}/g)?.join(" ")}</span>
          <Button
            size="sm"
            variant="ghost"
            icon
            aria-label="Copy key"
            onClick={() => void copy(secret, "Key copied")}
          >
            <Copy strokeWidth={1.7} />
          </Button>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <TextField
            label="Enter the 6-digit code to confirm"
            mono
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="123 456"
            className="w-[160px]"
            value={code}
            onChange={(event) => setCode(event.target.value)}
          />
          <Button type="submit" variant="pri" disabled={enable.isPending || !code.trim()}>
            Enable 2FA
          </Button>
        </div>
        {enable.isError ? <Callout tone="err">{errorMessage(enable.error)}</Callout> : null}
      </form>
    </div>
  );
}

function PasswordDialog({
  title,
  description,
  submitLabel,
  danger,
  path,
  onSuccess,
  onClose,
}: {
  title: string;
  description: string;
  submitLabel: string;
  danger?: boolean;
  path: string;
  onSuccess: (result: RecoveryCodesResponse | undefined) => void;
  onClose: () => void;
}) {
  const [password, setPassword] = useState("");
  const submit = useMutation({
    mutationFn: () =>
      api<RecoveryCodesResponse | undefined>(path, { method: "POST", body: { password } }),
    onSuccess,
  });
  return (
    <Dialog
      title={title}
      description={description}
      submitLabel={submitLabel}
      danger={danger}
      busy={submit.isPending}
      disabled={!password}
      error={errorMessage(submit.error)}
      onSubmit={() => submit.mutate()}
      onClose={onClose}
    >
      <TextField
        label="Your password"
        type="password"
        autoComplete="current-password"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
      />
    </Dialog>
  );
}

export function TwoFactorSettings({ user }: { user: PublicUser }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [codes, setCodes] = useState<string[] | null>(null);
  const [dialog, setDialog] = useState<"disable" | "codes" | null>(null);

  function setEnabled(enabled: boolean) {
    queryClient.setQueryData(meQuery.queryKey, (current) =>
      current ? { ...current, twoFactorEnabled: enabled } : current,
    );
  }

  if (codes) {
    return <RecoveryCodes codes={codes} onDone={() => setCodes(null)} />;
  }

  if (!user.twoFactorEnabled) {
    return (
      <Setup
        onEnabled={(recoveryCodes) => {
          setCodes(recoveryCodes);
          setEnabled(true);
          toast.show({ tone: "ok", title: "Two-factor authentication is on" });
        }}
      />
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Badge tone="run">Enabled</Badge>
      <span className="faint" style={{ fontSize: 12.5 }}>
        Sign-ins ask for a code from your authenticator app.
      </span>
      <span className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => setDialog("codes")}>
          <KeyRound strokeWidth={1.7} />
          New recovery codes
        </Button>
        <Button size="sm" variant="danger" onClick={() => setDialog("disable")}>
          Turn off
        </Button>
      </span>
      {dialog === "codes" ? (
        <PasswordDialog
          title="Create new recovery codes?"
          description="Your old recovery codes stop working."
          submitLabel="Create codes"
          path="/auth/2fa/recovery-codes"
          onSuccess={(result) => {
            setDialog(null);
            setCodes(result?.recoveryCodes ?? null);
          }}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog === "disable" ? (
        <PasswordDialog
          title="Turn off two-factor authentication?"
          description="Signing in will only need your password."
          submitLabel="Turn off"
          danger
          path="/auth/2fa/disable"
          onSuccess={() => {
            setDialog(null);
            setEnabled(false);
            toast.show({ tone: "ok", title: "Two-factor authentication is off" });
          }}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </div>
  );
}
