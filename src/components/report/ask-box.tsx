"use client";

import { useState } from "react";
import { LONGEST_QUESTION } from "@/domain/questions";
import { type FileRef, Problem, useFileAction } from "../request";
import { Button } from "../ui/button";
import { Input } from "../ui/input";

/** One question at a time. A suggested one is asked with a single click. */
export function AskBox({ file, waiting, suggested }: { file: FileRef; waiting: boolean; suggested: readonly string[] }) {
  const { run, pending, problem, setProblem } = useFileAction(file);
  const [question, setQuestion] = useState("");
  const busy = waiting || pending;
  async function ask(text: string) {
    if (busy) return;
    if (!text.trim()) return setProblem("Write a question first.");
    if (await run("ask", { question: text })) setQuestion("");
  }
  return (
    <div className="grid gap-2">
      <form
        className="flex items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void ask(question);
        }}
      >
        <div className="min-w-0 grow">
          <Input label="Your question" autoComplete="off" maxLength={LONGEST_QUESTION} value={question} onChange={(event) => setQuestion(event.target.value)} />
        </div>
        <Button type="submit" variant="secondary" pendingLabel={busy ? "Asking" : undefined}>
          Ask
        </Button>
      </form>
      <Problem>{problem}</Problem>
      {!busy && suggested.length > 0 && (
        <ul className="grid">
          {suggested.map((text) => (
            <li key={text}>
              <button type="button" className="min-h-8 text-left text-sm text-brand underline-offset-4 hover:underline" onClick={() => void ask(text)}>
                {text}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
