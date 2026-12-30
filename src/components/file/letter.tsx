"use client";

import { useState } from "react";
import type { Draft } from "@/domain/query";
import { type FileRef, Problem, useClick, useFileAction, useRequest } from "../request";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";

const NOT_SENT = "The email couldn't be sent. Your draft is saved, so you can try again.";

/** Ticked once, before the first email to a firm we don't know. */
export function ConfirmSender({ address, checked, onChange }: { address: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex items-start gap-3 rounded border border-warn bg-warn-soft p-3 text-sm">
      <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-brand" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span>
        {address} isn&apos;t on our broker list. I&apos;ve checked who they are, and it&apos;s fine to write to them about this business.
      </span>
    </label>
  );
}

/** A drafted email that a person can change, then sends. Nothing goes out by itself. */
export function LetterForm({
  file,
  action,
  input = {},
  emailId,
  draft,
  to,
  confirmSender = false,
  submit = "Send email",
  primary = true,
}: {
  file: FileRef;
  action: "send_email" | "send_decision_email";
  input?: Record<string, unknown>;
  emailId?: string | undefined;
  draft: Draft;
  to: string;
  confirmSender?: boolean;
  submit?: string;
  primary?: boolean;
}) {
  const { run, running, problem, setProblem } = useFileAction(file);
  const [letter, setLetter] = useState(draft);
  const [confirmed, setConfirmed] = useState(false);
  async function send() {
    if (confirmSender && !confirmed) {
      setProblem("Check who the sender is, then tick the box above.");
      return;
    }
    const result = await run<{ delivered?: boolean }>(action, {
      ...input,
      ...(emailId ? { emailId } : {}),
      ...(confirmSender ? { confirmSender: true } : {}),
      ...letter,
    });
    if (result?.delivered === false) setProblem(NOT_SENT);
  }
  return (
    <div className="grid gap-4">
      <p className="text-sm text-ink-muted">To {to}, from Tarnfield Submissions</p>
      <Input label="Subject" value={letter.subject} onChange={(event) => setLetter({ ...letter, subject: event.target.value })} />
      <Textarea
        label="Message"
        rows={Math.min(18, letter.text.split("\n").length + 3)}
        value={letter.text}
        onChange={(event) => setLetter({ ...letter, text: event.target.value })}
      />
      {confirmSender && <ConfirmSender address={to} checked={confirmed} onChange={setConfirmed} />}
      <div className="flex flex-wrap items-center gap-4">
        <Button variant={primary ? "primary" : "secondary"} pendingLabel={running ? "Sending" : undefined} onClick={() => void send()}>
          {submit}
        </Button>
        <Problem>{problem}</Problem>
      </div>
    </div>
  );
}

/** Moves the file on, and tells the broker with the same click if that's wanted. */
export function SendToUnderwriter({ file, draft, to, confirmSender }: { file: FileRef; draft: Draft; to: string; confirmSender: boolean }) {
  const { run, running, problem, setProblem } = useFileAction(file);
  const [tell, setTell] = useState(false);
  const [letter, setLetter] = useState(draft);
  const [confirmed, setConfirmed] = useState(false);
  return (
    <div className="grid justify-items-start gap-4">
      <label className="flex min-h-6 items-center gap-3 text-sm">
        <input type="checkbox" className="size-4 accent-brand" checked={tell} onChange={(event) => setTell(event.target.checked)} />
        Also tell the broker we have everything
      </label>
      {tell && (
        <div className="grid w-full gap-4">
          <Input label="Subject" value={letter.subject} onChange={(event) => setLetter({ ...letter, subject: event.target.value })} />
          <Textarea label={`Message to ${to}`} rows={8} value={letter.text} onChange={(event) => setLetter({ ...letter, text: event.target.value })} />
          {confirmSender && <ConfirmSender address={to} checked={confirmed} onChange={setConfirmed} />}
        </div>
      )}
      <Button
        pendingLabel={running ? "Sending" : undefined}
        onClick={() => {
          if (tell && confirmSender && !confirmed) setProblem("Check who the sender is, then tick the box above.");
          else void run("send_to_underwriter", tell ? { email: letter, ...(confirmSender ? { confirmSender: true } : {}) } : {});
        }}
      >
        Send to underwriter
      </Button>
      <Problem>{problem}</Problem>
    </div>
  );
}

/** Stands in for the broker in the demo, and says so. */
export function SimulateReply({ fileId }: { fileId: string }) {
  const { send, running, problem } = useRequest();
  const click = useClick();
  return (
    <div className="grid justify-items-start gap-2 rounded border border-line bg-canvas p-4">
      <p className="text-sm">
        <strong className="font-medium">Demo only.</strong> The brokers here are invented, so nobody will write back. This sends the sample
        broker&apos;s reply through the same inbox as any other email.
      </p>
      <Button
        variant="secondary"
        pendingLabel={running ? "Sending" : undefined}
        onClick={() => void send("reply", `submissions/${fileId}/simulate-reply`, { requestId: click.current() }).then((data) => data && click.done())}
      >
        Simulate broker reply
      </Button>
      <Problem>{problem}</Problem>
    </div>
  );
}
