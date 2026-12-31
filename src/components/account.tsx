"use client";

import { DESKS } from "@/domain/navigation";
import { ROLE_NAMES, type Role, ROLES } from "@/domain/people";
import { Problem, useRequest } from "./request";
import { Button } from "./ui/button";

export function ContinueAs({ role, primary = false }: { role: Role; primary?: boolean }) {
  const { send, running, problem } = useRequest();
  return (
    <div className="grid justify-items-start gap-2">
      <Button
        variant={primary ? "primary" : "secondary"}
        pendingLabel={running ? "Signing in" : undefined}
        onClick={() => void send(role, "auth/sign-in/demo", { role })}
      >
        {`Continue as ${ROLE_NAMES[role]}`}
      </Button>
      <Problem>{problem}</Problem>
    </div>
  );
}

const MAIN = ["assistant", "underwriter"] as const;
const REST = ROLES.filter((role) => !MAIN.some((main) => main === role));

/** The two people who work on every report. The other four are folded away. */
export function DemoSignIn({ people }: { people: Record<Role, { name: string; does: string }> }) {
  return (
    <div className="grid gap-6">
      <div className="grid gap-6 md:grid-cols-2">
        {MAIN.map((role) => (
          <section key={role} aria-labelledby={`desk-${role}`} className="grid content-between gap-6 rounded-card border border-line bg-surface p-6">
            <div className="grid gap-2">
              <h2 id={`desk-${role}`} className="text-xl font-semibold">
                {DESKS[role].title}
              </h2>
              <p className="font-medium">
                {people[role].name}, {ROLE_NAMES[role]}
              </p>
              <p className="text-ink-muted">{people[role].does}</p>
            </div>
            <ContinueAs role={role} primary={role === "assistant"} />
          </section>
        ))}
      </div>
      <details>
        <summary className="min-h-6 w-fit cursor-pointer text-sm text-brand">Other roles</summary>
        <ul className="mt-3 divide-y divide-line rounded-card border border-line bg-surface">
          {REST.map((role) => (
            <li key={role} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 p-4">
              <div className="min-w-0">
                <p className="font-medium">
                  {people[role].name}, {ROLE_NAMES[role]}
                </p>
                <p className="text-sm text-ink-muted">{people[role].does}</p>
              </div>
              <ContinueAs role={role} />
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
