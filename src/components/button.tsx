"use client";

import type { ComponentProps, MouseEvent } from "react";
import { LoaderCircle } from "lucide-react";
import { classNames } from "./class-names";

const variants = {
  primary: "border-brand bg-brand text-surface hover:underline",
  secondary: "border-control-line bg-surface text-ink hover:bg-canvas",
  quiet: "border-transparent bg-transparent text-brand hover:underline",
  danger: "border-bad bg-surface text-bad hover:bg-bad-soft",
};

interface ButtonProps extends ComponentProps<"button"> {
  variant?: keyof typeof variants;
  /** The current step in words, such as "Sending the email". Clicks are ignored while it is set. */
  working?: string | undefined;
}

export function Button({
  variant = "primary",
  working,
  type = "button",
  className,
  children,
  onClick,
  ...props
}: ButtonProps) {
  // The button isn't disabled while working, because that would drop keyboard focus.
  // Cancelling the click also stops a form from being submitted twice.
  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (working) event.preventDefault();
    else onClick?.(event);
  };

  return (
    <button
      {...props}
      type={type}
      aria-disabled={working ? true : undefined}
      onClick={handleClick}
      className={classNames(
        "inline-flex min-h-10 items-center justify-center gap-2 rounded-control border px-4 py-2 text-sm font-medium",
        "disabled:border-line disabled:bg-line disabled:text-ink-muted disabled:no-underline",
        variants[variant],
        className,
      )}
    >
      {working ? (
        <>
          <LoaderCircle aria-hidden="true" className="size-4 shrink-0" />
          {working}
        </>
      ) : (
        children
      )}
    </button>
  );
}
