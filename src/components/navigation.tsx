"use client";

import clsx from "clsx";
import { Archive, BookOpen, ChartColumn, CircleCheck, Files, FolderOpen, House, Settings, Users, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import type { NavigationLink } from "@/domain/navigation";

const ICONS: Record<string, LucideIcon> = { "/": House, "/cases": FolderOpen, "/approvals": CircleCheck, "/reports": Files, "/settings": Settings, "/records": Archive, "/people": Users, "/results": ChartColumn, "/rules": BookOpen };
const within = (path: string, href: string) => path === href || path.startsWith(`${href}/`);

/** `waiting` is the number beside Approvals. */
export function Navigation({ links, waiting }: { links: readonly NavigationLink[]; waiting?: ReactNode }) {
  const path = usePathname();
  // An open report belongs to Cases, or to the first screen for people without that link.
  const place = within(path, "/submissions") ? "/cases" : path;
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
              "inline-flex min-h-10 items-center gap-3 rounded border px-3 text-sm font-medium",
              href === current ? "border-line bg-surface text-brand" : "border-transparent text-ink-muted hover:bg-surface hover:text-ink",
            )}
          >
            {Icon && <Icon aria-hidden className="size-4 shrink-0" />}
            {label}
            {href === "/approvals" && waiting}
          </Link>
        );
      })}
    </nav>
  );
}
