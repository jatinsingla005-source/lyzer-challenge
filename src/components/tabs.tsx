"use client";

import type { ReactNode } from "react";
import { Tabs as Primitive } from "radix-ui";

interface TabsProps {
  /** Says what the tabs are for. Read out by screen readers. */
  label: string;
  items: readonly { value: string; label: string; count?: number; content: ReactNode; disabled?: boolean }[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
}

export function Tabs({ label, items, defaultValue, ...root }: TabsProps) {
  const first = defaultValue ?? items[0]?.value;
  return (
    <Primitive.Root {...root} {...(first && root.value === undefined ? { defaultValue: first } : {})}>
      <Primitive.List aria-label={label} className="flex flex-wrap gap-1 border-b border-line">
        {items.map((item) => (
          <Primitive.Trigger
            key={item.value}
            value={item.value}
            disabled={item.disabled ?? false}
            className="min-h-10 border-b-2 border-transparent px-3 py-2 text-sm text-ink-muted hover:text-ink disabled:text-ink-muted disabled:opacity-60 data-[state=active]:border-brand data-[state=active]:font-semibold data-[state=active]:text-brand"
          >
            {item.label}
            {item.count !== undefined && ` (${item.count})`}
          </Primitive.Trigger>
        ))}
      </Primitive.List>
      {items.map((item) => (
        <Primitive.Content key={item.value} value={item.value} className="py-4">
          {item.content}
        </Primitive.Content>
      ))}
    </Primitive.Root>
  );
}
