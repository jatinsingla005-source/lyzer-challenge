"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { Role } from "@/domain/people";
import type { Queue } from "@/domain/views";
import { get, post } from "./api";
import { Problem } from "./request";
import { useSwitchPerson } from "./switch-person";
import { Button } from "./ui/button";

/** The visitor plays everyone in the demo, so the next step may be somebody else's. The page stays on the same file. */
export function HandOn({ role, name }: { role: Role; name: string }) {
  const { switchTo, running, problem } = useSwitchPerson();
  return (
    <aside aria-label="Demo" className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded border border-line bg-surface p-4">
      <p>
        <strong className="font-medium">Demo only.</strong> The next step is {name}&apos;s. You can carry on as them.
      </p>
      <Button variant="secondary" pendingLabel={running ? "Signing in" : undefined} onClick={() => void switchTo(role)}>
        {`Continue as ${name}`}
      </Button>
      <Problem>{problem}</Problem>
    </aside>
  );
}

const TRIES = 30;
const wait = () => new Promise((resolve) => setTimeout(resolve, 1_000));
const UNFINISHED = ["received", "preparing"];

/** Sends every finished sample on, once the agents are done. Returns what went wrong, if anything did. */
async function sendFinished(): Promise<string | null> {
  for (let tries = 0; tries < TRIES; tries += 1) {
    const queue = await get<Queue>("submissions");
    if (!queue.ok) return queue.message;
    if (queue.data.files.some(({ status }) => UNFINISHED.includes(status))) {
      await wait();
      continue;
    }
    const ready = queue.data.files.filter(({ status }) => status === "ready_to_send");
    if (!ready.length) return "No sample is ready to send. Continue as the assistant to see what each one needs.";
    for (const { id } of ready) {
      const file = await get<{ version: number }>(`submissions/${id}`);
      if (!file.ok) return file.message;
      const sent = await post(`submissions/${id}/send_to_underwriter`, { requestId: crypto.randomUUID(), version: file.data.version, input: {} });
      if (!sent.ok) return sent.message;
    }
    return null;
  }
  return "The samples are still being prepared. Try again in a minute.";
}

/**
 * Lets a visitor who starts as the underwriter see a full desk. It takes the same steps they could
 * take by hand: continue as the assistant, send the finished files, and come back.
 */
export function FillDesk({ assistant }: { assistant: string }) {
  const router = useRouter();
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [refreshing, startRefresh] = useTransition();
  async function fill() {
    setWorking(true);
    setProblem(null);
    const started = await post("auth/sign-in/demo", { role: "assistant" });
    const wrong = started.ok ? await sendFinished() : started.message;
    const back = started.ok ? await post("auth/sign-in/demo", { role: "underwriter" }) : started;
    setWorking(false);
    setProblem(wrong ?? (back.ok ? null : back.message));
    startRefresh(() => router.refresh());
  }
  return (
    <div className="grid justify-items-start gap-2">
      <Button pendingLabel={working || refreshing ? "Sending the finished samples" : undefined} onClick={() => void fill()}>
        {`Send ${assistant.split(" ")[0]}'s finished samples`}
      </Button>
      <p className="text-sm text-ink-muted">Demo only. This does {assistant}&apos;s step for you, and the record shows it as theirs.</p>
      <Problem>{problem}</Problem>
    </div>
  );
}
