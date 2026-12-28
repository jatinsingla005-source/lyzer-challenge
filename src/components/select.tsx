import type { ComponentProps } from "react";
import { ChevronDown } from "lucide-react";
import { classNames } from "./class-names";
import { controlClasses, Field, type FieldText } from "./field";

interface SelectProps extends Omit<ComponentProps<"select">, "children" | "multiple">, FieldText {
  options: readonly { value: string; label: string; disabled?: boolean }[];
  /** Shown first, with an empty value, so nothing is chosen on the person's behalf. */
  emptyLabel?: string;
}

/** The browser's own select. Radix's version fails axe while its menu is open. */
export function Select({ label, hint, error, id, options, emptyLabel = "Choose one", className, ...props }: SelectProps) {
  return (
    <Field label={label} hint={hint} error={error} id={id}>
      {(control) => (
        <div className="relative">
          <select {...props} {...control} className={classNames(controlClasses, "appearance-none pr-10", className)}>
            <option value="">{emptyLabel}</option>
            {options.map((option) => (
              <option key={option.value} value={option.value} disabled={option.disabled}>
                {option.label}
              </option>
            ))}
          </select>
          <ChevronDown aria-hidden="true" className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2" />
        </div>
      )}
    </Field>
  );
}
