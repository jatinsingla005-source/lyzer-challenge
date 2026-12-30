import clsx from "clsx";
import { useId, type ComponentProps } from "react";
import { controlStyles, Field, fieldIds, type FieldText } from "./field";

export function Textarea({
  label,
  hint,
  error,
  className,
  rows = 4,
  ...props
}: ComponentProps<"textarea"> & FieldText) {
  const generatedId = useId();
  const id = props.id ?? generatedId;
  return (
    <Field id={id} label={label} hint={hint} error={error}>
      <textarea
        {...props}
        id={id}
        rows={rows}
        {...fieldIds(id, { hint, error }).aria}
        className={clsx(controlStyles, "py-2", className)}
      />
    </Field>
  );
}
