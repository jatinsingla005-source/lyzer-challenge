import type { Metadata } from "next";
import { DeskPage } from "@/components/desk";
import { DESKS } from "@/domain/navigation";

export const metadata: Metadata = { title: DESKS.assistant.title };

export default function AssistantPage() {
  return <DeskPage role="assistant" />;
}
