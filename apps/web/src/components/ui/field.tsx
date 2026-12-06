import { type ComponentProps, type ReactNode, useId } from "react";
import { cn } from "@/lib/utils";

type TextFieldProps = Omit<ComponentProps<"input">, "id"> & {
  label: ReactNode;
  labelAside?: ReactNode;
  hint?: ReactNode;
  error?: string;
  mono?: boolean;
};

export function TextField({
  label,
  labelAside,
  hint,
  error,
  mono,
  className,
  ...inputProps
}: TextFieldProps) {
  const id = useId();
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className="field">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="flabel">
          {label}
        </label>
        {labelAside}
      </div>
      <input
        id={id}
        className={cn("input", mono && "mono", className)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        {...inputProps}
      />
      {error ? (
        <span id={`${id}-error`} className="field-error">
          {error}
        </span>
      ) : hint ? (
        <span id={`${id}-hint`} className="hint">
          {hint}
        </span>
      ) : null}
    </div>
  );
}

export function Checkbox({
  label,
  checked,
  onChange,
}: {
  label: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-2">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="muted">{label}</span>
    </label>
  );
}
