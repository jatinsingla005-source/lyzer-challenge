"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import type { Guide } from "@/domain/guide";
import { currentTexts, readRuleForm, RULE_FIELDS } from "@/domain/rule-form";
import { Problem } from "./request";
import { ReasonForm, useChange } from "./send-form";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";

export function RestoreVersion({ id, version }: { id: string; version: number }) {
  const { change, running, problem, setProblem } = useChange();
  return (
    <ReasonForm
      label="Go back to this"
      name={`Go back to this: version ${version}`}
      title={`Go back to version ${version}`}
      description="This makes a new version with the old values. It needs approval, like any other change."
      submit="Ask for approval"
      running={running !== null}
      problem={problem}
      setProblem={setProblem}
      onSend={async (reason) => (await change("rules", { copyOf: id, reason })) !== null}
    />
  );
}

/** Only the values people may change. Each problem appears beside the value it's about. */
export function ChangeRules({ guide }: { guide: Guide }) {
  const router = useRouter();
  const { change, running, problem, setProblem } = useChange();
  const [texts, setTexts] = useState(() => currentTexts(guide));
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const { changes, errors: found } = readRuleForm(guide, texts);
    const wrong = { ...found, ...(reason.trim() ? {} : { reason: "Say why, so the person who approves it can judge." }) };
    setErrors(wrong);
    setProblem(null);
    const first = Object.keys(wrong)[0];
    if (first) {
      form.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
      return;
    }
    if (Object.keys(changes).length === 0) {
      setProblem("Nothing is different yet. Change at least one value.");
      return;
    }
    if (await change("rules", { changes, reason })) router.push("/rules");
  }

  return (
    <form noValidate onSubmit={(event) => void submit(event)} className="grid max-w-3xl gap-8">
      {RULE_FIELDS.map(({ title, fields }) => (
        <fieldset key={title} className="grid gap-4">
          <legend className="mb-2 text-xl font-semibold">{title}</legend>
          <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
            {fields.map(({ id, label, kind }) => (
              <div key={id} className={kind === "states" ? "sm:col-span-2" : "self-end"}>
                <Input
                  label={label}
                  name={id}
                  {...(kind === "dollars" ? { hint: "In dollars" } : kind === "states" ? { hint: "Two-letter codes with commas between them" } : { hint: "A whole number" })}
                  {...(kind === "states" ? {} : { inputMode: "numeric" as const })}
                  autoComplete="off"
                  value={texts[id]}
                  error={errors[id]}
                  onChange={(event) => setTexts((all) => ({ ...all, [id]: event.target.value }))}
                />
              </div>
            ))}
          </div>
        </fieldset>
      ))}
      <Textarea label="Why change this?" name="reason" rows={3} value={reason} error={errors.reason} onChange={(event) => setReason(event.target.value)} />
      <div className="grid justify-items-start gap-2">
        <Button type="submit" pendingLabel={running ? "Sending" : undefined}>
          Ask for approval
        </Button>
        <Problem>{problem}</Problem>
      </div>
    </form>
  );
}
