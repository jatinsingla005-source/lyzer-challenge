"use client";

import { type ReactNode, useState } from "react";
import { type FactValue, isDateKey, isYesNoKey } from "@/domain/facts";
import { factLabel, showValue } from "@/domain/labels";
import { type FileRef, Problem, useFileAction } from "../request";
import { Button } from "../ui/button";
import { Dialog, DialogClose } from "../ui/dialog";
import { Input } from "../ui/input";
import { Select } from "../ui/select";
import { Textarea } from "../ui/textarea";

/** A dialog with a form in it. It stays open until the server says yes. */
export function FormDialog({
  title,
  description,
  trigger,
  submit,
  pendingLabel,
  problem,
  running,
  onSubmit,
  children,
}: {
  title: string;
  description?: string;
  trigger: ReactNode;
  submit: string;
  pendingLabel: string;
  problem: string | null;
  running: boolean;
  onSubmit: () => Promise<boolean>;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const send = async () => {
    if (await onSubmit()) setOpen(false);
  };
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      title={title}
      {...(description ? { description } : {})}
      trigger={trigger}
      footer={
        <>
          <DialogClose asChild>
            <Button variant="secondary">Cancel</Button>
          </DialogClose>
          <Button pendingLabel={running ? pendingLabel : undefined} onClick={() => void send()}>
            {submit}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        {children}
        <Problem>{problem}</Problem>
      </div>
    </Dialog>
  );
}

/** An action that needs a reason, which goes into the record. */
export function ReasonAction({
  file,
  action,
  label,
  title,
  description,
  reasonLabel = "Reason",
  field = "reason",
  input = {},
  variant = "secondary",
  submit = label,
  initial = "",
}: {
  file: FileRef;
  action: string;
  label: string;
  title: string;
  description: string;
  reasonLabel?: string;
  field?: string;
  input?: Record<string, unknown>;
  variant?: "primary" | "secondary" | "quiet";
  submit?: string;
  /** What the box already says when it opens. */
  initial?: string;
}) {
  const { run, running, problem, setProblem } = useFileAction(file);
  const [reason, setReason] = useState(initial);
  return (
    <FormDialog
      title={title}
      description={description}
      trigger={<Button variant={variant}>{label}</Button>}
      submit={submit}
      pendingLabel="Saving"
      problem={problem}
      running={running !== null}
      onSubmit={async () => {
        if (!reason.trim()) {
          setProblem(`Fill in "${reasonLabel}" first.`);
          return false;
        }
        const done = (await run(action, { ...input, [field]: reason })) !== null;
        if (done) setReason("");
        return done;
      }}
    >
      <Textarea label={reasonLabel} rows={4} value={reason} onChange={(event) => setReason(event.target.value)} />
    </FormDialog>
  );
}

/** An action that needs nothing but a click. */
export function ClickAction({
  file,
  action,
  label,
  pendingLabel,
  variant = "secondary",
}: {
  file: FileRef;
  action: string;
  label: string;
  pendingLabel: string;
  variant?: "primary" | "secondary" | "quiet";
}) {
  const { run, running, problem } = useFileAction(file);
  return (
    <div className="grid gap-1">
      <Button variant={variant} pendingLabel={running ? pendingLabel : undefined} onClick={() => void run(action)}>
        {label}
      </Button>
      <Problem>{problem}</Problem>
    </div>
  );
}

/** The person says they've read a serious concern. The decision button sends the focus here. */
export function AcknowledgeConcern({ file, recommendationId, concernId }: { file: FileRef; recommendationId: string; concernId: string }) {
  const { run, running, problem } = useFileAction(file);
  return (
    <div className="grid justify-items-start gap-1">
      <Button
        id={`concern-${concernId}`}
        variant="secondary"
        pendingLabel={running ? "Saving" : undefined}
        onClick={() => void run("acknowledge_concern", { recommendationId, concernId })}
      >
        I&apos;ve read this
      </Button>
      <Problem>{problem}</Problem>
    </div>
  );
}

const CHOICES: Record<string, { value: string; label: string }[]> = {
  sprinklers: [
    { value: "yes", label: "Yes" },
    { value: "partial", label: "Partial" },
    { value: "no", label: "No" },
  ],
  status: [
    { value: "open", label: "Open" },
    { value: "closed", label: "Closed" },
  ],
};
const YES_NO = [
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
];

function FactInput({ factKey, value, onChange }: { factKey: string; value: string; onChange: (value: string) => void }) {
  const label = factLabel(factKey);
  const choices = isYesNoKey(factKey) ? YES_NO : CHOICES[factKey.split(".").at(-1)!];
  if (choices) return <Select label={label} placeholder="Choose one" options={choices} value={value} onValueChange={onChange} />;
  return (
    <Input
      label={label}
      type={isDateKey(factKey) ? "date" : "text"}
      hint={factKey.endsWith(".state") ? "Two letters, such as OH" : undefined}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

/** Enters one or more details. Leaving some empty is fine when there are several. */
export function EnterFacts({ file, keys, label, title, name }: { file: FileRef; keys: readonly string[]; label: string; title: string; name?: string }) {
  const { run, running, problem, setProblem } = useFileAction(file);
  const [values, setValues] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  return (
    <FormDialog
      title={title}
      description="The checks run again with what you enter. Your name and reason go into the record."
      trigger={
        <Button variant="quiet" aria-label={name} className="px-0 whitespace-nowrap">
          {label}
        </Button>
      }
      submit="Save"
      pendingLabel="Saving"
      problem={problem}
      running={running !== null}
      onSubmit={async () => {
        const facts = keys.flatMap((key) => (values[key]?.trim() ? [{ key, value: values[key] }] : []));
        if (!facts.length || !reason.trim()) {
          setProblem(facts.length ? "Say how you know this." : "Enter a value first.");
          return false;
        }
        const done = (await run("correct_fact", { facts, reason })) !== null;
        if (done) {
          setValues({});
          setReason("");
        }
        return done;
      }}
    >
      {keys.map((key) => (
        <FactInput key={key} factKey={key} value={values[key] ?? ""} onChange={(value) => setValues((all) => ({ ...all, [key]: value }))} />
      ))}
      <Textarea label="How do you know?" rows={2} value={reason} onChange={(event) => setReason(event.target.value)} />
    </FormDialog>
  );
}

/** Chooses between the values the documents gave. */
export function SettleFact({ file, factKey, choices }: { file: FileRef; factKey: string; choices: readonly { value: FactValue; from: string }[] }) {
  const { run, running, problem, setProblem } = useFileAction(file);
  const [chosen, setChosen] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const label = factLabel(factKey);
  return (
    <FormDialog
      title={`Which is right? ${label}`}
      description="Both values stay in the record, with your reason."
      trigger={
        <Button variant="quiet" className="px-0" aria-label={`Choose the right value for ${label}`}>
          Choose the right one
        </Button>
      }
      submit="Save"
      pendingLabel="Saving"
      problem={problem}
      running={running !== null}
      onSubmit={async () => {
        if (chosen === null || !reason.trim()) {
          setProblem(chosen === null ? "Choose a value first." : "Say how you know.");
          return false;
        }
        return (await run("settle_contradiction", { key: factKey, value: choices[chosen]!.value, reason })) !== null;
      }}
    >
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">Values in the documents</legend>
        {choices.map(({ value, from }, index) => (
          <label key={String(value)} className="flex min-h-10 items-center gap-3">
            <input type="radio" name={factKey} className="size-4 accent-brand" checked={chosen === index} onChange={() => setChosen(index)} />
            <span>
              {showValue(factKey, value)} <span className="text-sm text-ink-muted">{from}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <Textarea label="How do you know?" rows={2} value={reason} onChange={(event) => setReason(event.target.value)} />
    </FormDialog>
  );
}

/** Two businesses in one email. */
export function SplitFile({ file, documents }: { file: FileRef; documents: readonly { id: string; name: string }[] }) {
  const { run, running, problem } = useFileAction(file);
  const [chosen, setChosen] = useState<string[]>([]);
  return (
    <FormDialog
      title="Split this submission"
      description="The documents you choose move to a new submission, and both are read again. The email is copied to it."
      trigger={<Button variant="secondary">Split this submission</Button>}
      submit="Split"
      pendingLabel="Splitting"
      problem={problem}
      running={running !== null}
      onSubmit={async () => (await run("split_file", { documentIds: chosen })) !== null}
    >
      <fieldset className="grid gap-1">
        <legend className="mb-1 text-sm font-medium">Documents to move</legend>
        {documents.map(({ id, name }) => (
          <label key={id} className="flex min-h-8 items-center gap-3">
            <input
              type="checkbox"
              className="size-4 accent-brand"
              checked={chosen.includes(id)}
              onChange={() => setChosen((all) => (all.includes(id) ? all.filter((each) => each !== id) : [...all, id]))}
            />
            {name}
          </label>
        ))}
      </fieldset>
    </FormDialog>
  );
}

/** Claimant names are hidden until someone assigned to the file asks, and asking is recorded. */
export function ShowNames({ file }: { file: FileRef }) {
  const { run, running, problem } = useFileAction(file);
  const [names, setNames] = useState<{ key: string; name: string }[]>();
  return (
    <div className="grid justify-items-start gap-2">
      {names ? (
        <ul className="text-sm">
          {names.map(({ key, name }) => (
            <li key={key}>
              Claimant {key.split(".")[2]}: {name}
            </li>
          ))}
        </ul>
      ) : (
        <Button
          variant="secondary"
          pendingLabel={running ? "Opening" : undefined}
          onClick={() => void run<{ names: { key: string; name: string }[] }>("reveal_names").then((data) => data && setNames(data.names))}
        >
          Show claimant names
        </Button>
      )}
      <p className="text-sm text-ink-muted">Looking at names is written in the record.</p>
      <Problem>{problem}</Problem>
    </div>
  );
}

/** What the broker said by phone. It becomes a source like any other. */
export const PhoneNote = ({ file }: { file: FileRef }) => (
  <ReasonAction
    file={file}
    action="add_note"
    input={{ kind: "phone" }}
    field="text"
    label="Add a phone note"
    title="Add a phone note"
    description="Write what the broker told you. The file is read again with it, and facts from it are marked as a phone note."
    reasonLabel="What did they say?"
    submit="Save note"
  />
);
