"use client";

import { useState } from "react";
import type { Action } from "@/domain/permissions";
import type { Draft } from "@/domain/query";
import { type FileRef, Problem, useFileAction } from "../request";
import { Button } from "../ui/button";
import { Dialog, DialogClose } from "../ui/dialog";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";

const CHOICES = [
  { value: "quote", label: "Quote", variant: "good" },
  { value: "refer", label: "Refer", variant: "warn" },
  { value: "decline", label: "Decline", variant: "bad" },
] as const;
type Choice = (typeof CHOICES)[number]["value"];

/** One click decides. The three buttons are equally strong, so the page doesn't nudge anyone. */
export function DecisionForm({
  file,
  actions,
  quoteNotice,
  unread,
  condition,
  referral,
}: {
  file: FileRef;
  actions: readonly Action[];
  /** Shown under the buttons when a quote goes past the usual limits. */
  quoteNotice: string | null;
  /** Serious concerns that still have to be acknowledged. The first one gets the focus. */
  unread: readonly string[];
  /** The condition of the quote the agent recommends. It goes with a quote unless the person changes it. */
  condition: string;
  referral: Draft;
}) {
  const { run, running, problem, setProblem } = useFileAction(file);
  const [note, setNote] = useState("");
  const [conditions, setConditions] = useState(condition);
  const [tell, setTell] = useState(false);
  const [letter, setLetter] = useState(referral);
  const extra = "Add a note or condition";
  const reason = note.trim() ? { reason: note } : {};

  function decide(choice: Choice) {
    if (choice !== "refer" && unread.length) {
      setProblem("Acknowledge each serious concern first.");
      return document.getElementById(`concern-${unread[0]!}`)?.focus();
    }
    void run(choice, {
      ...reason,
      ...(choice === "quote" && conditions.trim() ? { conditions } : {}),
      ...(choice === "refer" && tell ? { email: letter } : {}),
    });
  }

  return (
    <section aria-label="Your decision" className="grid gap-2">
      <div className="grid auto-cols-fr grid-flow-col gap-2">
        {CHOICES.filter(({ value }) => actions.includes(value)).map(({ value, label, variant }) => (
          <Button
            key={value}
            variant={variant}
            aria-describedby={value === "quote" && quoteNotice ? "quote-notice" : undefined}
            pendingLabel={running === value ? "Saving" : undefined}
            onClick={() => decide(value)}
          >
            {label}
          </Button>
        ))}
      </div>
      {quoteNotice && (
        <p id="quote-notice" className="text-sm text-ink-muted">
          {quoteNotice}
        </p>
      )}
      <Problem>{problem}</Problem>
      <Dialog
        title={extra}
        trigger={
          <Button variant="quiet" className="-ml-4 justify-self-start">
            {extra}
          </Button>
        }
        footer={
          <DialogClose asChild>
            <Button>Done</Button>
          </DialogClose>
        }
      >
        <div className="grid gap-4">
          <Textarea label="Note" rows={3} hint="For our record. The broker doesn't see it." value={note} onChange={(event) => setNote(event.target.value)} />
          <Textarea label="Conditions of a quote" rows={3} hint="These go into the broker's email." value={conditions} onChange={(event) => setConditions(event.target.value)} />
          {actions.includes("refer") && (
            <label className="flex min-h-6 items-center gap-3 text-sm">
              <input type="checkbox" className="size-4 accent-brand" checked={tell} onChange={(event) => setTell(event.target.checked)} />
              If I refer it, tell the broker it may take longer
            </label>
          )}
          {tell && (
            <>
              <Input label="Subject" value={letter.subject} onChange={(event) => setLetter({ ...letter, subject: event.target.value })} />
              <Textarea label="Message" rows={6} value={letter.text} onChange={(event) => setLetter({ ...letter, text: event.target.value })} />
            </>
          )}
        </div>
      </Dialog>
    </section>
  );
}
