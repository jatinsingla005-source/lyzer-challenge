import clsx from "clsx";
import { useId, type ComponentProps } from "react";
import { controlStyles, Field, fieldIds, type FieldText } from "./field";

export function Input({ label, hint, error, className, ...props }: ComponentProps<"input"> & FieldText) {
  const generatedId = useId();
  const id = props.id ?? generatedId;
  return (
    <Field id={id} label={label} hint={hint} error={error}>
      <input {...props} id={id} {...fieldIds(id, { hint, error }).aria} className={clsx(controlStyles, "h-10", className)} />
    </Field>
  );
}
