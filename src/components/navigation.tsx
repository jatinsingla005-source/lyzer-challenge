"use client";

import clsx from "clsx";
import { Archive, BookOpen, ChartColumn, Files, House, Users, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { NavigationLink } from "@/domain/navigation";

const ICONS: Record<string, LucideIcon> = { "/": House, "/reports": Files, "/records": Archive, "/people": Users, "/results": ChartColumn, "/rules": BookOpen };
const within = (path: string, href: string) => path === href || path.startsWith(`${href}/`);

export function Navigation({ links }: { links: readonly NavigationLink[] }) {
  const path = usePathname();
  // An open report belongs to Reports, or to the first screen for people without that link.
  const place = within(path, "/submissions") ? "/reports" : path;
  const current = links.find(({ href }) => href !== "/" && within(place, href))?.href ?? "/";
  return (
    <nav aria-label="Main" className="flex flex-wrap gap-1 lg:flex-col">
      {links.map(({ href, label }) => {
        const Icon = ICONS[href];
        return (
          <Link
            key={href}
            href={href}
            aria-current={href === current ? "page" : undefined}
            className={clsx(
              "inline-flex min-h-10 items-center gap-3 rounded px-3 text-sm font-medium",
              href === current ? "bg-brand-soft text-brand" : "text-ink-muted hover:bg-surface hover:text-ink",
            )}
          >
            {Icon && <Icon aria-hidden className="size-4 shrink-0" />}
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
