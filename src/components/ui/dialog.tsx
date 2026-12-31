"use client";

import clsx from "clsx";
import { X } from "lucide-react";
import { Dialog as Radix } from "radix-ui";
import type { ComponentProps, ReactNode, RefObject } from "react";

type OverlayProps = Pick<ComponentProps<typeof Radix.Root>, "open" | "defaultOpen" | "onOpenChange"> & {
  title: string;
  description?: string;
  trigger?: ReactNode;
  footer?: ReactNode;
  /** Gets the focus back when nothing in the page opened it directly, such as a menu that has closed. */
  returnFocusTo?: RefObject<HTMLElement | null>;
  children?: ReactNode;
};

function Overlay({
  title,
  description,
  trigger,
  footer,
  returnFocusTo,
  children,
  placement,
  ...root
}: OverlayProps & { placement: string }) {
  return (
    <Radix.Root {...root}>
      {trigger && <Radix.Trigger asChild>{trigger}</Radix.Trigger>}
      <Radix.Portal>
        <Radix.Overlay className="fixed inset-0 z-40 bg-ink/50" />
        <Radix.Content
          {...(description ? {} : { "aria-describedby": undefined })}
          onCloseAutoFocus={(event) => {
            if (!returnFocusTo?.current) return;
            event.preventDefault();
            returnFocusTo.current.focus();
          }}
          className={clsx("fixed z-50 flex flex-col bg-surface shadow-overlay", placement)}
        >
          <div className="flex items-start justify-between gap-4 border-b border-line px-6 py-4">
            <div className="min-w-0">
              <Radix.Title className="text-xl font-semibold wrap-break-word">{title}</Radix.Title>
              {description && (
                <Radix.Description className="text-sm text-ink-muted">{description}</Radix.Description>
              )}
            </div>
            <Radix.Close aria-label="Close" className="-mr-2 grid size-9 shrink-0 place-items-center rounded hover:bg-canvas">
              <X aria-hidden className="size-5" />
            </Radix.Close>
          </div>
          {children && (
            // Focusable so long content can be scrolled by keyboard.
            <div role="group" aria-label={title} tabIndex={0} className="grow overflow-y-auto px-6 py-4 -outline-offset-2">
              {children}
            </div>
          )}
          {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line px-6 py-4">{footer}</div>}
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}

export function Dialog(props: OverlayProps) {
  return (
    <Overlay
      {...props}
      placement="top-1/2 left-1/2 max-h-[calc(100dvh-2rem)] w-[min(32rem,calc(100vw-2rem))] -translate-1/2 rounded-card"
    />
  );
}

export function SidePanel(props: OverlayProps) {
  return <Overlay {...props} placement="inset-y-0 right-0 w-[min(40rem,100vw)]" />;
}

export const DialogClose = Radix.Close;
