"use client";

import { ArrowUpRight, Check, X } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import type { Action } from "@/domain/permissions";
import type { Draft } from "@/domain/query";
import { type FileRef, Problem, useFileAction } from "../request";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";

const CHOICES = [
  { value: "quote", label: "Quote", done: "Record decision", variant: "good", icon: Check },
  { value: "refer", label: "Refer", done: "Record referral", variant: "warn", icon: ArrowUpRight },
  { value: "decline", label: "Decline", done: "Record decision", variant: "bad", icon: X },
] as const;
type Choice = (typeof CHOICES)[number]["value"];

/** The three buttons are equally strong and none is chosen at the start, so the page doesn't nudge anyone. */
export function DecisionForm({
  file,
  actions,
  whyNoQuote,
  unread,
  referral,
  children,
}: {
  file: FileRef;
  actions: readonly Action[];
  /** Shown beside the button when this person can't quote. */
  whyNoQuote: string | null;
  /** Serious concerns that still have to be acknowledged. The first one gets the focus. */
  unread: readonly string[];
  referral: Draft;
  /** What else they can do, until they choose one of the three. */
  children?: ReactNode;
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
      return document.getElementById(`concern-${unread[0]!}`)?.focus();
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

  function cancel() {
    setChoice(null);
    setNoReason(false);
    setProblem(null);
  }

  return (
    <div ref={form} className="grid gap-4">
      {choice && (
        <div className="grid items-start gap-4 md:grid-cols-2">
          <Textarea
            label="Reason"
            name="reason"
            rows={2}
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
                  <Textarea label="Message" rows={6} value={letter.text} onChange={(event) => setLetter({ ...letter, text: event.target.value })} />
                </>
              )}
            </div>
          )}
        </div>
      )}
      <Problem>{problem}</Problem>
      {whyNoQuote && (
        <p id="why-no-quote" className="text-sm text-ink-muted">
          {whyNoQuote}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <div className="flex flex-wrap gap-2 max-sm:*:px-2">
          {choice ? (
            <>
              <Button pendingLabel={running ? "Saving" : undefined} onClick={() => record(choice)}>
                {CHOICES.find(({ value }) => value === choice)!.done}
              </Button>
              <Button variant="quiet" onClick={cancel}>
                Cancel
              </Button>
            </>
          ) : (
            children
          )}
        </div>
        <div role="group" aria-label="Your decision" className="flex grow gap-2 sm:grow-0">
          {CHOICES.filter(({ value }) => value === "quote" || actions.includes(value)).map(({ value, label, variant, icon: Icon }) => (
            <Button
              key={value}
              // Once one is chosen, the other two step back.
              variant={choice === null || choice === value ? variant : "secondary"}
              aria-pressed={choice === value}
              aria-describedby={value === "quote" && whyNoQuote ? "why-no-quote" : undefined}
              disabled={!actions.includes(value)}
              onClick={() => setChoice(value)}
              className="grow sm:min-w-32"
            >
              <Icon aria-hidden className="size-4" />
              {label}
            </Button>
          ))}
        </div>
      </div>
    </div>
  );
}
