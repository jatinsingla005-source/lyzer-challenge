"use client";

import { Tabs as Radix } from "radix-ui";
import { type ReactNode, useState } from "react";

export type Tab = { value: string; label: string; count?: number; disabled?: boolean; content: ReactNode };

/** Until someone picks a tab, an open tab that empties gives way to the default one, so the page doesn't look empty when it isn't. */
export function Tabs({ label, tabs, defaultValue }: { label: string; tabs: readonly Tab[]; defaultValue: string }) {
  const [first] = useState(defaultValue);
  const [picked, setPicked] = useState<string>();
  const emptied = tabs.find(({ value }) => value === first)?.count === 0;
  return (
    <Radix.Root value={picked ?? (emptied ? defaultValue : first)} onValueChange={setPicked}>
      <Radix.List aria-label={label} className="flex flex-wrap gap-x-6 border-b border-line">
        {tabs.map((tab) => (
          <Radix.Trigger
            key={tab.value}
            value={tab.value}
            data-tab={tab.value}
            disabled={tab.disabled}
            className="-mb-px min-h-10 border-b-2 border-transparent text-sm font-medium text-ink-muted hover:text-ink disabled:cursor-not-allowed disabled:line-through data-[state=active]:border-brand data-[state=active]:text-brand"
          >
            {tab.label}
            {tab.count !== undefined && ` (${tab.count})`}
          </Radix.Trigger>
        ))}
      </Radix.List>
      {tabs.map((tab) => (
        <Radix.Content key={tab.value} value={tab.value} className="py-4">
          {tab.content}
        </Radix.Content>
      ))}
    </Radix.Root>
  );
}
