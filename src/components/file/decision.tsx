"use client";

import { useRef, useState } from "react";
import type { Action } from "@/domain/permissions";
import type { Draft } from "@/domain/query";
import { type FileRef, Problem, useFileAction } from "../request";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";

const CHOICES = [
  { value: "quote", label: "Quote", done: "Record decision" },
  { value: "decline", label: "Decline", done: "Record decision" },
  { value: "refer", label: "Refer to a senior underwriter", done: "Refer this file" },
] as const;
type Choice = (typeof CHOICES)[number]["value"];

/** Nothing is chosen at the start, so the page doesn't nudge anyone. */
export function DecisionForm({
  file,
  actions,
  whyNoQuote,
  unread,
  referral,
}: {
  file: FileRef;
  actions: readonly Action[];
  /** Shown in place of the choice when this person can't quote. */
  whyNoQuote: string | null;
  /** High concerns that still have to be acknowledged. The first one gets the focus. */
  unread: readonly string[];
  referral: Draft;
}) {
  const { run, running, problem, setProblem } = useFileAction(file);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [reason, setReason] = useState("");
  const [conditions, setConditions] = useState("");
  const [tell, setTell] = useState(false);
  const [letter, setLetter] = useState(referral);
  const form = useRef<HTMLDivElement>(null);
  const [missing, setMissing] = useState<"choice" | "reason" | null>(null);

  function stop(what: "choice" | "reason") {
    setMissing(what);
    setProblem(null);
    form.current?.querySelector<HTMLElement>(what === "choice" ? "input[type=radio]:not(:disabled)" : "textarea[name=reason]")?.focus();
  }
  function record() {
    if (choice === null) return stop("choice");
    if (choice !== "refer" && unread.length) {
      setProblem("Acknowledge each serious concern first.");
      document.getElementById(`concern-${unread[0]}`)?.focus();
      return;
    }
    if (!reason.trim()) return stop("reason");
    setMissing(null);
    void run(choice, {
      reason,
      ...(choice === "quote" && conditions.trim() ? { conditions } : {}),
      ...(choice === "refer" && tell ? { email: letter } : {}),
    });
  }

  return (
    <div ref={form} className="grid gap-4">
      <fieldset className="grid gap-1" aria-describedby={missing === "choice" ? "choice-missing" : undefined}>
        <legend className="mb-1 text-xl font-semibold">Your decision</legend>
        {CHOICES.filter(({ value }) => value === "quote" || actions.includes(value)).map(({ value, label }) => {
          const blocked = !actions.includes(value);
          return (
            <label key={value} className={`flex min-h-10 items-center gap-3 ${blocked ? "text-ink-muted" : ""}`}>
              <input
                type="radio"
                name="decision"
                className="size-4 shrink-0 accent-brand"
                disabled={blocked}
                checked={choice === value}
                onChange={() => {
                  setChoice(value);
                  setMissing(null);
                }}
              />
              {label}
            </label>
          );
        })}
        {whyNoQuote && <p className="text-sm text-ink-muted">{whyNoQuote}</p>}
        {missing === "choice" && (
          <p id="choice-missing" role="alert" className="text-sm text-bad">
            Choose a decision first.
          </p>
        )}
      </fieldset>
      <Textarea
        label="Reason"
        name="reason"
        rows={4}
        hint="For our record. The broker doesn't see it."
        error={missing === "reason" ? "Write your reason first." : undefined}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
      {choice === "quote" && (
        <Textarea
          label="Conditions (optional)"
          rows={2}
          hint="Such as a roof inspection. These go into the broker's email."
          value={conditions}
          onChange={(event) => setConditions(event.target.value)}
        />
      )}
      {choice === "refer" && (
        <div className="grid gap-4">
          <label className="flex min-h-6 items-center gap-3 text-sm">
            <input type="checkbox" className="size-4 accent-brand" checked={tell} onChange={(event) => setTell(event.target.checked)} />
            Also tell the broker it may take longer
          </label>
          {tell && (
            <>
              <Input label="Subject" value={letter.subject} onChange={(event) => setLetter({ ...letter, subject: event.target.value })} />
              <Textarea label="Message" rows={8} value={letter.text} onChange={(event) => setLetter({ ...letter, text: event.target.value })} />
            </>
          )}
        </div>
      )}
      <Button pendingLabel={running ? "Saving" : undefined} onClick={record}>
        {CHOICES.find(({ value }) => value === choice)?.done ?? "Record decision"}
      </Button>
      <Problem>{problem}</Problem>
    </div>
  );
}
