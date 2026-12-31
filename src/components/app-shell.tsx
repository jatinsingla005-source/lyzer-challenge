import clsx from "clsx";
import Link from "next/link";
import type { ReactNode } from "react";
import { product } from "@/config/product";
import { linksFor } from "@/domain/navigation";
import type { Person } from "@/domain/people";
import { Navigation } from "./navigation";
import { ProfileMenu } from "./profile-menu";
import { Search } from "./search";

/** `person` is left out on pages anyone can see, which have no menu. */
export function AppShell({ children, person, waiting }: { children: ReactNode; person?: Person; waiting?: ReactNode }) {
  return (
    <>
      <a
        href="#main"
        className="sr-only z-50 rounded bg-surface px-4 py-2 text-brand focus:not-sr-only focus:absolute focus:top-2 focus:left-2"
      >
        Skip to main content
      </a>
      <header
        className={clsx(
          "flex flex-wrap items-center gap-x-6 gap-y-2 px-6 py-3",
          person && "border-b border-line bg-canvas lg:fixed lg:inset-y-0 lg:left-0 lg:w-55 lg:flex-col lg:flex-nowrap lg:items-stretch lg:gap-6 lg:border-r lg:border-b-0 lg:p-4",
        )}
      >
        <Link href="/" className="inline-flex min-h-10 items-center text-xl font-semibold text-brand lg:px-3">
          {product.shortName}
        </Link>
        {person && (
          <>
            <Navigation links={linksFor(person)} waiting={waiting} />
            <div className="ml-auto min-w-0 lg:mt-auto lg:ml-0">
              <ProfileMenu person={{ name: person.name, role: person.role }} />
            </div>
          </>
        )}
      </header>
      <div className={clsx(person && "lg:pl-55")}>
        <div className="mx-auto max-w-7xl px-6">
          {person && (
            <div className="pt-6">
              <Search />
            </div>
          )}
          <main id="main" tabIndex={-1} className="py-6 outline-none">
            {children}
          </main>
        </div>
      </div>
    </>
  );
}
