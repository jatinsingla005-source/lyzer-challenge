import clsx from "clsx";
import type { ComponentProps, MouseEvent } from "react";

type ButtonProps = ComponentProps<"button"> & {
  /** The last three are only for a decision: quote, refer and decline. */
  variant?: "primary" | "secondary" | "quiet" | "good" | "warn" | "bad";
  /** Shown in place of the label while the action runs. Clicks are ignored. */
  pendingLabel?: string | undefined;
};

const variants = {
  primary: "border border-brand/20 bg-brand-soft text-brand hover:border-brand/60",
  secondary: "border border-line bg-surface text-ink hover:border-control-line",
  good: "border border-good/20 bg-good-soft text-good hover:border-good/60",
  warn: "border border-warn/20 bg-warn-soft text-warn hover:border-warn/60",
  bad: "border border-bad/20 bg-bad-soft text-bad hover:border-bad/60",
  quiet: "text-brand underline-offset-4 hover:underline",
};

export function Button({
  variant = "primary",
  pendingLabel,
  type = "button",
  className,
  children,
  onClick,
  ...props
}: ButtonProps) {
  const pending = pendingLabel !== undefined;
  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (pending) event.preventDefault();
    else onClick?.(event);
  };

  return (
    <button
      {...props}
      type={type}
      // aria-disabled keeps focus on the button while it works.
      aria-disabled={pending || undefined}
      onClick={pending || onClick ? handleClick : undefined}
      className={clsx(
        "inline-flex min-h-10 items-center justify-center gap-2 rounded px-4 py-2 text-sm font-medium transition-colors",
        "disabled:cursor-not-allowed disabled:border disabled:border-line disabled:bg-canvas disabled:text-ink-muted",
        variants[variant],
        className,
      )}
    >
      {pending ? pendingLabel : children}
    </button>
  );
}
