import { type FormEvent, type ReactNode, useEffect, useId, useRef } from "react";
import { Button } from "./button";
import { Callout } from "./callout";

export function Dialog({
  title,
  description,
  children,
  submitLabel,
  danger,
  busy,
  error,
  disabled,
  onSubmit,
  onClose,
}: {
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  submitLabel: string;
  danger?: boolean;
  busy?: boolean;
  error?: string;
  disabled?: boolean;
  onSubmit: () => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    formRef.current?.querySelector<HTMLInputElement>("input")?.focus();
  }, []);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!disabled && !busy) {
      onSubmit();
    }
  }

  return (
    <div className="overlay">
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close dialog"
        className="absolute inset-0 cursor-default"
        onClick={onClose}
      />
      <form
        ref={formRef}
        className="modal relative flex max-w-[440px] flex-col gap-4 p-5"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onSubmit={submit}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            onClose();
          }
        }}
      >
        <div className="flex flex-col gap-1.5">
          <h2 id={titleId} className="h2">
            {title}
          </h2>
          {description ? <span className="muted">{description}</span> : null}
        </div>
        {children}
        {error ? <Callout tone="err">{error}</Callout> : null}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant={danger ? "danger-solid" : "pri"}
            disabled={disabled || busy}
          >
            {busy ? "Working…" : submitLabel}
          </Button>
        </div>
      </form>
    </div>
  );
}
