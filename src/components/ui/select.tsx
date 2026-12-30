"use client";

import clsx from "clsx";
import { Check, ChevronDown } from "lucide-react";
import { Select as Radix } from "radix-ui";
import { useId, type ComponentProps } from "react";
import { controlStyles, Field, fieldIds, type FieldText } from "./field";

type SelectProps = ComponentProps<typeof Radix.Root> &
  FieldText & {
    placeholder: string;
    options: readonly { value: string; label: string; disabled?: boolean }[];
  };

export function Select({ label, hint, error, placeholder, options, ...props }: SelectProps) {
  const id = useId();
  const { labelId, aria } = fieldIds(id, { hint, error });
  return (
    <Field id={id} label={label} hint={hint} error={error}>
      <Radix.Root {...props}>
        <Radix.Trigger
          id={id}
          aria-labelledby={`${labelId} ${id}`}
          {...aria}
          className={clsx(
            controlStyles,
            "flex h-10 items-center justify-between gap-2 text-left data-placeholder:text-ink-muted",
          )}
        >
          <span className="truncate">
            <Radix.Value placeholder={placeholder} />
          </span>
          <Radix.Icon asChild>
            <ChevronDown aria-hidden className="size-4 shrink-0" />
          </Radix.Icon>
        </Radix.Trigger>
        <Radix.Portal>
          <Radix.Content
            position="popper"
            sideOffset={4}
            className="z-50 max-h-(--radix-select-content-available-height) min-w-(--radix-select-trigger-width) overflow-hidden rounded border border-line bg-surface shadow-overlay"
          >
            <Radix.Viewport className="p-1">
              {options.map((option) => (
                <Radix.Item
                  key={option.value}
                  value={option.value}
                  disabled={option.disabled ?? false}
                  className="flex min-h-9 cursor-default items-center justify-between gap-4 rounded px-2 text-base outline-none select-none data-disabled:text-ink-muted data-highlighted:bg-brand data-highlighted:text-surface"
                >
                  <Radix.ItemText>{option.label}</Radix.ItemText>
                  <Radix.ItemIndicator>
                    <Check aria-hidden className="size-4" />
                  </Radix.ItemIndicator>
                </Radix.Item>
              ))}
            </Radix.Viewport>
          </Radix.Content>
        </Radix.Portal>
      </Radix.Root>
    </Field>
  );
}
