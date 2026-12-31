"use client";

import { useState } from "react";
import { LONGEST_FEEDBACK } from "@/domain/feedback";
import { type FileRef, Problem, useFileAction } from "../request";
import { Button } from "../ui/button";
import { Textarea } from "../ui/textarea";

/** What the assistant wants the agent to look at again. It can't change a fact or a rule. */
export function RequestChange({ file }: { file: FileRef }) {
  const { run, running, problem, setProblem } = useFileAction(file);
  const [feedback, setFeedback] = useState("");
  async function send() {
    if (!feedback.trim()) return setProblem("Say what to change first.");
    if (await run("request_change", { feedback })) setFeedback("");
  }
  return (
    <div className="grid justify-items-start gap-3">
      <div className="w-full">
        <Textarea label="What should the agent change?" rows={3} maxLength={LONGEST_FEEDBACK} value={feedback} onChange={(event) => setFeedback(event.target.value)} />
      </div>
      <Button variant="secondary" pendingLabel={running ? "Asking" : undefined} onClick={() => void send()}>
        Request a change
      </Button>
      <Problem>{problem}</Problem>
    </div>
  );
}
