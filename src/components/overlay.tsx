"use client";

import type { ReactNode } from "react";
import { X } from "lucide-react";
import { Dialog as Primitive } from "radix-ui";
import { classNames } from "./class-names";

export interface OverlayProps {
  title: string;
  description?: string;
  /** The button that opens it. Leave out when `open` is controlled. */
  trigger?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
}

/** What Dialog and SidePanel share. Only their position differs. */
export function Overlay({
  title,
  description,
  trigger,
  footer,
  children,
  position,
  ...root
}: OverlayProps & { position: string }) {
  return (
    <Primitive.Root {...root}>
      {trigger && <Primitive.Trigger asChild>{trigger}</Primitive.Trigger>}
      <Primitive.Portal>
        <Primitive.Overlay className="fixed inset-0 z-10 bg-ink/40" />
        <Primitive.Content
          // Radix warns unless a missing description is stated explicitly.
          {...(description ? {} : { "aria-describedby": undefined })}
          className={classNames("fixed z-10 flex flex-col bg-surface shadow-overlay", position)}
        >
          <header className="flex items-start justify-between gap-4 border-b border-line p-4">
            <div className="min-w-0">
              <Primitive.Title className="text-lg font-semibold break-words">{title}</Primitive.Title>
              {description && (
                <Primitive.Description className="text-sm text-ink-muted">{description}</Primitive.Description>
              )}
            </div>
            <Primitive.Close
              aria-label="Close"
              className="flex size-10 shrink-0 items-center justify-center rounded-control hover:bg-canvas"
            >
              <X aria-hidden="true" className="size-5" />
            </Primitive.Close>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto p-4 break-words">{children}</div>
          {footer && <footer className="flex flex-wrap justify-end gap-2 border-t border-line p-4">{footer}</footer>}
        </Primitive.Content>
      </Primitive.Portal>
    </Primitive.Root>
  );
}
