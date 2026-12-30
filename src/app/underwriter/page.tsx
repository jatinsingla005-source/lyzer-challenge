import type { Metadata } from "next";
import { DeskPage, DESKS } from "@/components/desk";

export const metadata: Metadata = { title: DESKS.underwriter.title };

export default function UnderwriterPage() {
  return <DeskPage role="underwriter" />;
}
