"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { post } from "../api";

const REFRESH_MS = 2_000;
const SEEN_MS = 30_000;
const IDLE_MS = 2 * 60_000;

/** Loads the page again while the file is being prepared, so nobody has to press reload. */
export function RefreshWhilePreparing() {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) router.refresh();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [router]);
  return null;
}

/** Tells the server the file is open and someone is really using it. Time away isn't counted. */
export function Viewing({ fileId }: { fileId: string }) {
  const lastUsed = useRef(0);
  useEffect(() => {
    lastUsed.current = Date.now();
    const used = () => {
      lastUsed.current = Date.now();
    };
    const tell = () => {
      if (!document.hidden && Date.now() - lastUsed.current < IDLE_MS) void post(`submissions/${fileId}/viewing`);
    };
    tell();
    const timer = setInterval(tell, SEEN_MS);
    const events = ["pointermove", "keydown", "scroll"] as const;
    events.forEach((name) => window.addEventListener(name, used, { passive: true }));
    return () => {
      clearInterval(timer);
      events.forEach((name) => window.removeEventListener(name, used));
    };
  }, [fileId]);
  return null;
}
