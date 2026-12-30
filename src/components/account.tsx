"use client";

import { useState } from "react";
import { ROLE_NAMES, type Role, ROLES } from "@/domain/people";
import { Problem, useRequest } from "./request";
import { Button } from "./ui/button";
import { Dialog, DialogClose } from "./ui/dialog";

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

const MAIN = [
  { role: "assistant", title: "Prepare submissions" },
  { role: "underwriter", title: "Decide submissions" },
] as const;
const REST = ROLES.filter((role) => !MAIN.some((main) => main.role === role));

/** The two people who work on every submission first, then everyone else. */
export function DemoSignIn({ people }: { people: Record<Role, { name: string; does: string }> }) {
  return (
    <div className="grid gap-8">
      <div className="grid gap-6 md:grid-cols-2">
        {MAIN.map(({ role, title }) => (
          <section key={role} aria-labelledby={`desk-${role}`} className="grid content-between gap-6 rounded border border-line bg-surface p-6">
            <div className="grid gap-2">
              <h2 id={`desk-${role}`} className="text-xl font-semibold">
                {title}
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
      <section aria-labelledby="everyone-else" className="grid gap-3">
        <h2 id="everyone-else" className="text-xl font-semibold">
          Everyone else
        </h2>
        <ul className="divide-y divide-line rounded border border-line bg-surface">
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
      </section>
    </div>
  );
}

export function Account({ name, role }: { name: string; role: Role }) {
  const { send, running, problem } = useRequest();
  const [asking, setAsking] = useState(false);
  const startAgain = async () => {
    if (await send("again", "auth/demo/start-again")) setAsking(false);
  };
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <p className="text-sm">
        {name}
        <span className="text-ink-muted">, {ROLE_NAMES[role]}</span>
      </p>
      <Dialog
        open={asking}
        onOpenChange={setAsking}
        title="Start again?"
        description="You get a new copy of the eight sample submissions. The old copy's records are kept, but you can't go back to it."
        trigger={<Button variant="quiet">Start again</Button>}
        footer={
          <>
            <DialogClose asChild>
              <Button variant="secondary">Cancel</Button>
            </DialogClose>
            <Button pendingLabel={running === "again" ? "Starting" : undefined} onClick={() => void startAgain()}>
              Start again
            </Button>
          </>
        }
      >
        {problem && <Problem>{problem}</Problem>}
      </Dialog>
      <Button
        variant="quiet"
        pendingLabel={running === "out" ? "Signing out" : undefined}
        onClick={() => void send("out", "auth/sign-out")}
      >
        Switch role
      </Button>
      {!asking && <Problem>{problem}</Problem>}
    </div>
  );
}
