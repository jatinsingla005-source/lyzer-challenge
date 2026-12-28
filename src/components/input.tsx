import type { ComponentProps } from "react";
import { classNames } from "./class-names";
import { controlClasses, Field, type FieldText } from "./field";

export function Input({ label, hint, error, id, className, ...props }: ComponentProps<"input"> & FieldText) {
  return (
    <Field label={label} hint={hint} error={error} id={id}>
      {(control) => <input {...props} {...control} className={classNames(controlClasses, className)} />}
    </Field>
  );
}
