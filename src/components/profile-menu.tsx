"use client";

import clsx from "clsx";
import { BookOpen, ChevronsUpDown, LogOut, RotateCcw, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DropdownMenu as Radix } from "radix-ui";
import { useRef, useState } from "react";
import { DEMO_PEOPLE, type Person, ROLE_NAMES, type Role, ROLES } from "@/domain/people";
import { RULES_UNDER_NAME } from "@/domain/navigation";
import { Problem, useRequest } from "./request";
import { useSwitchPerson } from "./switch-person";
import { Button } from "./ui/button";
import { Dialog, DialogClose } from "./ui/dialog";

const initials = (name: string) => name.split(" ").map(([first]) => first).join("").slice(0, 2);

/** A name with its role under it. */
function Named({ name, role }: { name: string; role: Role }) {
  return (
    <>
      <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-brand-soft text-sm font-medium text-brand">
        {initials(name)}
      </span>
      <span className="grid min-w-0 text-left">
        <span className="truncate font-medium">{name}</span>
        <span className="truncate text-ink-muted">{ROLE_NAMES[role]}</span>
      </span>
    </>
  );
}

const item = "flex min-h-10 items-center gap-3 rounded px-2 py-1 text-sm outline-none data-highlighted:bg-canvas";
const Icon = ({ of: Shape }: { of: LucideIcon }) => <Shape aria-hidden className="mx-2 size-4 shrink-0 text-ink-muted" />;

/** Everything about the person who is signed in: who they are, who else a visitor can be, and starting over. */
export function ProfileMenu({ person: { name, role } }: { person: Pick<Person, "name" | "role"> }) {
  const router = useRouter();
  const trigger = useRef<HTMLButtonElement>(null);
  const [asking, setAsking] = useState(false);
  const { switchTo, running: switching, problem: notSwitched } = useSwitchPerson();
  const { send, running, problem } = useRequest();
  const reset = async () => {
    if (!(await send("reset", "auth/demo/start-again"))) return;
    setAsking(false);
    // The report that was open belongs to the old copy.
    router.push("/");
  };
  return (
    <div>
      <Radix.Root modal={false}>
        <Radix.Trigger
          ref={trigger}
          aria-busy={switching || undefined}
          className={clsx("flex w-full items-center gap-3 rounded p-2 text-sm hover:bg-surface data-[state=open]:bg-surface", switching && "opacity-60")}
        >
          <Named name={name} role={role} />
          <ChevronsUpDown aria-hidden className="ml-auto size-4 shrink-0 text-ink-muted" />
        </Radix.Trigger>
        <Radix.Portal>
          <Radix.Content align="end" sideOffset={6} collisionPadding={12} className="z-40 w-72 rounded-card border border-line bg-surface p-2 shadow-overlay">
            <Radix.Label className="px-2 py-1 text-sm text-ink-muted">Continue as</Radix.Label>
            <Radix.RadioGroup value={role} onValueChange={(chosen) => chosen !== role && void switchTo(chosen as Role)}>
              {ROLES.map((each) => (
                <Radix.RadioItem key={each} value={each} textValue={DEMO_PEOPLE[each].name} className={clsx(item, each === role && "bg-brand-soft")}>
                  <Named name={DEMO_PEOPLE[each].name} role={each} />
                </Radix.RadioItem>
              ))}
            </Radix.RadioGroup>
            <Radix.Separator className="my-2 h-px bg-line" />
            {RULES_UNDER_NAME.includes(role) && (
              <Radix.Item asChild className={item}>
                <Link href="/rules">
                  <Icon of={BookOpen} />
                  Rules
                </Link>
              </Radix.Item>
            )}
            <Radix.Item className={item} onSelect={() => setAsking(true)}>
              <Icon of={RotateCcw} />
              Reset demo
            </Radix.Item>
            <Radix.Item className={item} onSelect={() => void send("out", "auth/sign-out")}>
              <Icon of={LogOut} />
              Sign out
            </Radix.Item>
          </Radix.Content>
        </Radix.Portal>
      </Radix.Root>
      <Dialog
        open={asking}
        onOpenChange={setAsking}
        returnFocusTo={trigger}
        title="Reset the demo?"
        description="You get a new copy of the eight sample submissions. The old copy's records are kept, but you can't go back to it."
        footer={
          <>
            <DialogClose asChild>
              <Button variant="secondary">Cancel</Button>
            </DialogClose>
            <Button pendingLabel={running === "reset" ? "Resetting" : undefined} onClick={() => void reset()}>
              Reset demo
            </Button>
          </>
        }
      >
        {problem && <Problem>{problem}</Problem>}
      </Dialog>
      {!asking && <Problem>{notSwitched ?? problem}</Problem>}
    </div>
  );
}
