import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

type Variant = "default" | "pri" | "ghost" | "danger" | "danger-solid";
type Size = "md" | "sm" | "lg" | "xl";

export type ButtonStyle = {
  variant?: Variant;
  size?: Size;
  icon?: boolean;
  className?: string;
};

export function buttonClass({ variant = "default", size = "md", icon, className }: ButtonStyle) {
  return cn(
    "btn",
    variant !== "default" && variant,
    size !== "md" && size,
    icon && "icon",
    className,
  );
}

export function Button({
  variant,
  size,
  icon,
  className,
  type = "button",
  ...props
}: ComponentProps<"button"> & ButtonStyle) {
  return (
    <button type={type} className={buttonClass({ variant, size, icon, className })} {...props} />
  );
}
