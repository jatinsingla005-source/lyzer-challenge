"use client";

import clsx from "clsx";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { NavigationLink } from "@/domain/navigation";

const within = (path: string, href: string) => path === href || path.startsWith(`${href}/`);

export function Navigation({ links }: { links: readonly NavigationLink[] }) {
  const path = usePathname();
  // A submission has no screen of its own in the list, so it belongs to the first one.
  const current = links.find(({ href }) => href !== "/" && within(path, href))?.href ?? "/";
  return (
    <nav aria-label="Main" className="flex flex-wrap gap-x-6">
      {links.map(({ href, label }) => (
        <Link
          key={href}
          href={href}
          aria-current={href === current ? "page" : undefined}
          className={clsx(
            "-mb-px inline-flex min-h-10 items-center border-b-2 text-sm font-medium",
            href === current ? "border-brand text-brand" : "border-transparent text-ink-muted hover:text-ink",
          )}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
