import Link from "next/link";
import { redirect } from "next/navigation";
import { ROLE_NAMES, type Role } from "@/domain/people";
import { viewer } from "@/server/auth/page";
import { DEMO_CAST, inDemo } from "@/server/demo/cast";
import { ContinueAs } from "./account";
import { AppShell } from "./app-shell";

export const DESKS = {
  assistant: { path: "/assistant", title: "Prepare submissions" },
  underwriter: { path: "/underwriter", title: "Decide submissions" },
} as const satisfies Partial<Record<Role, { path: string; title: string }>>;

/** One role's own way in, for a bookmark or a link. Someone already in that role goes straight to their work. */
export async function DeskPage({ role }: { role: keyof typeof DESKS }) {
  const person = await viewer();
  if (person?.role === role) redirect("/");
  const { name, does } = DEMO_CAST[role];
  return (
    <AppShell {...(person ? { person } : {})}>
      <div className="grid max-w-prose justify-items-start gap-4">
        <h1 className="text-2xl font-semibold">{DESKS[role].title}</h1>
        {inDemo() ? (
          <>
            <p className="font-medium">
              {name}, {ROLE_NAMES[role]}
            </p>
            <p>{does}</p>
            <ContinueAs role={role} primary />
          </>
        ) : (
          <p>Demo sign-in is switched off on this site.</p>
        )}
        <Link href="/" className="inline-flex min-h-6 items-center text-sm text-brand underline underline-offset-4">
          {person ? "Back to your own work" : "See everyone you can continue as"}
        </Link>
      </div>
    </AppShell>
  );
}
