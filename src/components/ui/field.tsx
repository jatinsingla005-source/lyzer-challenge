import { CircleAlert } from "lucide-react";
import type { ReactNode } from "react";

export type FieldText = {
  label: string;
  hint?: string | undefined;
  error?: string | undefined;
};

export const controlStyles =
  "w-full rounded border border-control-line bg-surface px-3 text-base text-ink aria-invalid:border-bad disabled:cursor-not-allowed disabled:border-line disabled:bg-canvas disabled:text-ink-muted";

/** The ids that connect a control to its label, hint and error. */
export function fieldIds(id: string, { hint, error }: Pick<FieldText, "hint" | "error">) {
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ");
  return {
    labelId: `${id}-label`,
    aria: { "aria-invalid": error ? true : undefined, "aria-describedby": describedBy || undefined },
  };
}

export function Field({ id, label, hint, error, children }: FieldText & { id: string; children: ReactNode }) {
  return (
    <div className="grid gap-1">
      <label id={`${id}-label`} htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {hint && (
        <p id={`${id}-hint`} className="text-sm text-ink-muted">
          {hint}
        </p>
      )}
      {children}
      {error && (
        <p id={`${id}-error`} className="flex items-start gap-1 text-sm text-bad">
          <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          {error}
        </p>
      )}
    </div>
  );
}
