"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { post } from "./api";

/** One request at a time. The page then loads again, so it shows what the server now says. */
export function useRequest() {
  const router = useRouter();
  const [running, setRunning] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [refreshing, startRefresh] = useTransition();
  const pending = running !== null || refreshing;
  async function send<T extends object>(name: string, path: string, body?: unknown): Promise<T | null> {
    if (pending) return null;
    setRunning(name);
    setProblem(null);
    const answer = await post<T>(path, body);
    setRunning(null);
    if (!answer.ok) setProblem(answer.message);
    // Someone else got there first, so show what they did.
    if (answer.ok || answer.code === "changed") startRefresh(() => router.refresh());
    return answer.ok ? answer.data : null;
  }
  return { send, running, problem, setProblem, pending };
}

export const Problem = ({ children }: { children: string | null }) => (
  <p role="alert" className="text-sm text-bad empty:hidden">
    {children}
  </p>
);

/** The same click keeps its ID until the server answers, so sending it twice counts once. */
export function useClick() {
  const id = useRef<string | null>(null);
  return {
    current: () => (id.current ??= crypto.randomUUID()),
    done: () => {
      id.current = null;
    },
  };
}

export interface FileRef {
  id: string;
  version: number;
}

/** Runs an action on one file. */
export function useFileAction({ id, version }: FileRef) {
  const { send, running, problem, setProblem, pending } = useRequest();
  const click = useClick();
  async function run<T extends object>(action: string, input: unknown = {}): Promise<T | null> {
    const data = await send<T>(action, `submissions/${id}/${action}`, { requestId: click.current(), version, input });
    if (data) click.done();
    return data;
  }
  return { run, running, problem, setProblem, pending };
}
