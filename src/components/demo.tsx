"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Role } from "@/domain/people";
import type { Queue } from "@/domain/views";
import { get, post } from "./api";
import { Problem } from "./request";
import { useSwitchPerson } from "./switch-person";
import { Button } from "./ui/button";
import { EmptyState, ErrorState, Skeleton } from "./ui/states";

/** The visitor plays everyone in the demo, so the next step may be somebody else's. The page stays on the same file. */
export function HandOn({ role, name }: { role: Role; name: string }) {
  const { switchTo, running, problem } = useSwitchPerson();
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
      <p className="text-sm">The next step is {name}&apos;s.</p>
      <Button variant="secondary" pendingLabel={running ? "Signing in" : undefined} onClick={() => void switchTo(role)}>
        {`Continue as ${name}`}
      </Button>
      <Problem>{problem}</Problem>
    </div>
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

/** Continues as the assistant, sends the finished reports, and comes back. Returns what went wrong, if anything did. */
async function sendAsAssistant(): Promise<string | null> {
  const signedIn = await post("auth/sign-in/demo", { role: "assistant" });
  if (!signedIn.ok) return signedIn.message;
  const problem = await sendFinished();
  const back = await post("auth/sign-in/demo", { role: "underwriter" });
  return problem ?? (back.ok ? null : back.message);
}

/**
 * Gives a visitor who starts as the underwriter a full desk. It takes the same steps they could take
 * by hand, and the record shows them as the assistant's.
 */
export function FillDesk({ assistant }: { assistant: string }) {
  const router = useRouter();
  const started = useRef(false);
  const [problem, setProblem] = useState<string | null>(null);

  const fill = useCallback(() => {
    void sendAsAssistant().then((wrong) => {
      if (wrong === null) router.refresh();
      else setProblem(wrong);
    });
  }, [router]);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    fill();
  }, [fill]);
  function again() {
    setProblem(null);
    fill();
  }

  if (problem) {
    return (
      <ErrorState title="Your reports didn't arrive" action={<Button onClick={again}>Try again</Button>}>
        {problem}
      </ErrorState>
    );
  }
  return (
    <div className="grid gap-4">
      <p role="status">{assistant} is sending you the finished reports. This takes up to a minute.</p>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {[1, 2, 3].map((column) => (
          <Skeleton key={column} className="h-40 w-full" />
        ))}
      </div>
    </div>
  );
}

/** For a visitor who has been the assistant: the reports are still on that desk. */
export function SeeReports({ assistant }: { assistant: string }) {
  const { switchTo, running, problem } = useSwitchPerson();
  return (
    <EmptyState
      title="Nothing to decide yet"
      action={
        <>
          <Button pendingLabel={running ? "Signing in" : undefined} onClick={() => void switchTo("assistant")}>
            {`See ${assistant}'s reports`}
          </Button>
          <Problem>{problem}</Problem>
        </>
      }
    >
      Reports appear here once {assistant} sends them to you.
    </EmptyState>
  );
}
