import Link from "next/link";
import type { ReactNode } from "react";
import { product } from "@/config/product";
import { linksFor } from "@/domain/navigation";
import type { Person } from "@/domain/people";
import { Account } from "./account";
import { Navigation } from "./navigation";
import { Search } from "./search";

/** `person` is left out on pages anyone can see. */
export function AppShell({ children, person }: { children: ReactNode; person?: Person }) {
  return (
    <>
      <a
        href="#main"
        className="sr-only z-50 rounded bg-surface px-4 py-2 text-brand focus:not-sr-only focus:absolute focus:top-2 focus:left-2"
      >
        Skip to main content
      </a>
      <header className="border-b border-line bg-surface">
        <div className="mx-auto max-w-7xl px-6">
          <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-8 gap-y-2 py-2">
            <Link href="/" className="inline-flex min-h-6 items-center font-semibold">
              {product.shortName}
            </Link>
            {person && (
              <>
                <Search />
                <Account name={person.name} role={person.role} />
              </>
            )}
          </div>
          {person && <Navigation links={linksFor(person)} />}
        </div>
      </header>
      <main id="main" tabIndex={-1} className="mx-auto max-w-7xl px-6 py-8 outline-none">
        {children}
      </main>
    </>
  );
}
