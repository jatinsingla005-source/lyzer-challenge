import clsx from "clsx";
import { useId, type ComponentProps } from "react";

/** The wrapper scrolls sideways, so it takes focus and can be scrolled by keyboard. */
export function Table({ caption, children, className, ...props }: ComponentProps<"table"> & { caption: string }) {
  const captionId = useId();
  return (
    <div
      role="region"
      aria-labelledby={captionId}
      tabIndex={0}
      className="overflow-x-auto rounded-card border border-line bg-surface"
    >
      <table {...props} className={clsx("w-full border-collapse text-left text-sm", className)}>
        <caption id={captionId} className="px-4 py-3 text-left text-sm font-medium">
          {caption}
        </caption>
        {children}
      </table>
    </div>
  );
}

export function TableHeader({ className, ...props }: ComponentProps<"th">) {
  return (
    <th
      scope="col"
      {...props}
      className={clsx("border-y border-line bg-canvas px-4 py-2 font-medium text-ink-muted", className)}
    />
  );
}

export function TableRow({ selected, className, ...props }: ComponentProps<"tr"> & { selected?: boolean }) {
  return (
    <tr
      {...props}
      className={clsx(
        "border-b border-line in-[tbody:last-child]:last:border-b-0",
        selected ? "bg-canvas *:first:border-l-4 *:first:border-l-brand" : "hover:bg-canvas",
        className,
      )}
    />
  );
}

export function TableCell({ className, ...props }: ComponentProps<"td">) {
  return <td {...props} className={clsx("px-4 py-3 align-middle wrap-break-word", className)} />;
}
