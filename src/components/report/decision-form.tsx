"use client";

import clsx from "clsx";
import { useRef, useState } from "react";
import type { Action } from "@/domain/permissions";
import type { Draft } from "@/domain/query";
import { type FileRef, Problem, useFileAction } from "../request";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";

const CHOICES = [
  { value: "quote", label: "Quote", done: "Record decision" },
  { value: "refer", label: "Refer", done: "Record referral" },
  { value: "decline", label: "Decline", done: "Record decision" },
] as const;
type Choice = (typeof CHOICES)[number]["value"];

/** A concern can be on a tab that isn't open. Focusing a tab opens it. */
function showConcern(id: string) {
  const focus = () => document.getElementById(`concern-${id}`)?.focus();
  document.querySelector<HTMLElement>("[data-tab=report]")?.focus();
  requestAnimationFrame(focus);
}

/** The three buttons look the same and none is chosen at the start, so the page doesn't nudge anyone. */
export function DecisionForm({
  file,
  actions,
  whyNoQuote,
  unread,
  referral,
}: {
  file: FileRef;
  actions: readonly Action[];
  /** Shown beside the button when this person can't quote. */
  whyNoQuote: string | null;
  /** Serious concerns that still have to be acknowledged. The first one gets the focus. */
  unread: readonly string[];
  referral: Draft;
}) {
  const { run, running, problem, setProblem } = useFileAction(file);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [reason, setReason] = useState("");
  const [conditions, setConditions] = useState("");
  const [tell, setTell] = useState(false);
  const [letter, setLetter] = useState(referral);
  const [noReason, setNoReason] = useState(false);
  const form = useRef<HTMLDivElement>(null);

  function record(chosen: Choice) {
    if (chosen !== "refer" && unread.length) {
      setProblem("Acknowledge each serious concern first.");
      return showConcern(unread[0]!);
    }
    if (!reason.trim()) {
      setNoReason(true);
      setProblem(null);
      return form.current?.querySelector<HTMLElement>("textarea[name=reason]")?.focus();
    }
    setNoReason(false);
    void run(chosen, {
      reason,
      ...(chosen === "quote" && conditions.trim() ? { conditions } : {}),
      ...(chosen === "refer" && tell ? { email: letter } : {}),
    });
  }

  return (
    <div ref={form} className="grid gap-4">
      <div role="group" aria-label="Your decision" className="flex gap-2">
        {CHOICES.filter(({ value }) => value === "quote" || actions.includes(value)).map(({ value, label }) => (
          <Button
            key={value}
            variant="secondary"
            aria-pressed={choice === value}
            aria-describedby={value === "quote" && whyNoQuote ? "why-no-quote" : undefined}
            disabled={!actions.includes(value)}
            onClick={() => setChoice(choice === value ? null : value)}
            className={clsx("flex-1 px-2!", choice === value && "border-brand! bg-brand-soft! text-brand!")}
          >
            {label}
          </Button>
        ))}
      </div>
      {whyNoQuote && (
        <p id="why-no-quote" className="text-sm text-ink-muted">
          {whyNoQuote}
        </p>
      )}
      {choice && (
        <>
          <Textarea
            label="Reason"
            name="reason"
            rows={3}
            hint="For our record. The broker doesn't see it."
            error={noReason ? "Write your reason first." : undefined}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
          {choice === "quote" && (
            <Textarea
              label="Conditions (optional)"
              rows={2}
              hint="These go into the broker's email."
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
          <Button pendingLabel={running ? "Saving" : undefined} onClick={() => record(choice)}>
            {CHOICES.find(({ value }) => value === choice)!.done}
          </Button>
        </>
      )}
      <Problem>{problem}</Problem>
    </div>
  );
}
