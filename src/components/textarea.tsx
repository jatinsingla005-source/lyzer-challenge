import type { ComponentProps } from "react";
import { classNames } from "./class-names";
import { controlClasses, Field, type FieldText } from "./field";

export function Textarea({ label, hint, error, id, className, ...props }: ComponentProps<"textarea"> & FieldText) {
  return (
    <Field label={label} hint={hint} error={error} id={id}>
      {(control) => <textarea rows={4} {...props} {...control} className={classNames(controlClasses, className)} />}
    </Field>
  );
}
