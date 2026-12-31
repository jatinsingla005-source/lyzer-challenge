"use client";

import { type ReactNode, useState } from "react";
import { FormDialog } from "./file/forms";
import { Problem, useClick, useRequest } from "./request";
import { Button } from "./ui/button";
import { Textarea } from "./ui/textarea";

type Variant = "primary" | "secondary" | "quiet";

/** Sends one change that isn't about a file, and counts a repeated click once. */
export function useChange() {
  const { send, ...rest } = useRequest();
  const click = useClick();
  async function change<T extends object>(path: string, input?: unknown): Promise<T | null> {
    const data = await send<T>(path, path, { requestId: click.current(), ...(input === undefined ? {} : { input }) });
    if (data) click.done();
    return data;
  }
  return { change, ...rest };
}

/** Asks first, because it can't be undone with one click. */
export function ConfirmButton({
  path,
  label,
  title,
  description,
  pendingLabel,
  variant = "secondary",
  name,
}: {
  path: string;
  label: string;
  title: string;
  description: string;
  pendingLabel: string;
  variant?: Variant;
  /** What a screen reader hears, when several buttons share the same label. */
  name?: string;
}) {
  const { change, running, problem } = useChange();
  return (
    <FormDialog
      title={title}
      description={description}
      trigger={
        <Button variant={variant} aria-label={name}>
          {label}
        </Button>
      }
      submit={label}
      pendingLabel={pendingLabel}
      problem={problem}
      running={running !== null}
      onSubmit={async () => (await change(path)) !== null}
    >
      {null}
    </FormDialog>
  );
}

export function ChangeButton({ path, label, pendingLabel, variant = "secondary", name }: { path: string; label: string; pendingLabel: string; variant?: Variant; name?: string }) {
  const { change, running, problem } = useChange();
  return (
    <div className="grid justify-items-start gap-1">
      <Button variant={variant} aria-label={name} pendingLabel={running ? pendingLabel : undefined} onClick={() => void change(path)}>
        {label}
      </Button>
      <Problem>{problem}</Problem>
    </div>
  );
}

/** A form in a dialog that always asks why, because the reason goes into the record. */
export function ReasonForm({
  label,
  name,
  title,
  description,
  submit,
  variant = "secondary",
  onSend,
  running,
  problem,
  setProblem,
  children,
}: {
  label: string;
  name?: string;
  title: string;
  description: string;
  submit: string;
  variant?: Variant;
  onSend: (reason: string) => Promise<boolean>;
  running: boolean;
  problem: string | null;
  setProblem: (problem: string | null) => void;
  children?: ReactNode;
}) {
  const [reason, setReason] = useState("");
  return (
    <FormDialog
      title={title}
      description={description}
      trigger={
        <Button variant={variant} aria-label={name}>
          {label}
        </Button>
      }
      submit={submit}
      pendingLabel="Saving"
      problem={problem}
      running={running}
      onSubmit={async () => {
        if (!reason.trim()) {
          setProblem("Give a reason first.");
          return false;
        }
        const done = await onSend(reason);
        if (done) setReason("");
        return done;
      }}
    >
      {children}
      <Textarea label="Reason" rows={3} value={reason} onChange={(event) => setReason(event.target.value)} />
    </FormDialog>
  );
}
