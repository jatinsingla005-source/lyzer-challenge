import type { Metadata } from "next";
import { DeskPage, DESKS } from "@/components/desk";

export const metadata: Metadata = { title: DESKS.assistant.title };

export default function AssistantPage() {
  return <DeskPage role="assistant" />;
}
