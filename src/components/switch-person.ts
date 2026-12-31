"use client";

import { usePathname, useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { Role } from "@/domain/people";
import type { Queue } from "@/domain/views";
import { get, post } from "./api";

/** The report that's open, if one is. */
const reportIn = (path: string) => /^\/submissions\/([0-9a-f-]{36})$/.exec(path)?.[1];

/** Signs in as someone else in the demo. The open report stays open if they may see it. */
export function useSwitchPerson() {
  const router = useRouter();
  const report = reportIn(usePathname());
  const [running, setRunning] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [refreshing, startRefresh] = useTransition();

  async function switchTo(role: Role): Promise<void> {
    if (running || refreshing) return;
    setRunning(true);
    setProblem(null);
    const answer = await post("auth/sign-in/demo", { role });
    const theirs = answer.ok && report ? await get<Queue>("submissions") : null;
    setRunning(false);
    if (!answer.ok) return setProblem(answer.message);
    const stays = theirs?.ok && theirs.data.files.some(({ id }) => id === report);
    startRefresh(() => {
      // The page may have loaded while nobody was signed in, which sends it Home. So the report is asked for by name.
      if (stays) router.replace(`/submissions/${report}`);
      else router.push("/");
      router.refresh();
    });
  }
  return { switchTo, running: running || refreshing, problem };
}
