import type { Metadata } from "next";
import { DeskPage } from "@/components/desk";
import { DESKS } from "@/domain/navigation";

export const metadata: Metadata = { title: DESKS.underwriter.title };

export default function UnderwriterPage() {
  return <DeskPage role="underwriter" />;
}
