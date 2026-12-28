import { useId, type ReactNode } from "react";
import { CircleAlert } from "lucide-react";

export interface FieldText {
  label: string;
  hint?: string | undefined;
  error?: string | undefined;
}

export const controlClasses =
  "w-full min-h-10 rounded-control border border-control-line bg-surface px-3 py-2 text-base text-ink " +
  "aria-invalid:border-bad disabled:bg-canvas disabled:text-ink-muted";

interface ControlProps {
  id: string;
  "aria-invalid": true | undefined;
  "aria-describedby": string | undefined;
}

interface FieldProps extends FieldText {
  id?: string | undefined;
  children: (control: ControlProps) => ReactNode;
}

/** The visible label, hint and error that every input shares. */
export function Field({ id, label, hint, error, children }: FieldProps) {
  const generatedId = useId();
  const controlId = id ?? generatedId;
  const hintId = `${controlId}-hint`;
  const errorId = `${controlId}-error`;
  const describedBy = [hint && hintId, error && errorId].filter(Boolean).join(" ");

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={controlId} className="text-sm font-medium">
        {label}
      </label>
      {hint && (
        <p id={hintId} className="text-sm text-ink-muted">
          {hint}
        </p>
      )}
      {children({
        id: controlId,
        "aria-invalid": error ? true : undefined,
        "aria-describedby": describedBy || undefined,
      })}
      {error && (
        <p id={errorId} className="flex items-start gap-1 text-sm text-bad">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {error}
        </p>
      )}
    </div>
  );
}
