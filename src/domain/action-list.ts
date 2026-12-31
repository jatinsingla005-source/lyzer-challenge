import type { FileRow } from "./views";

export interface ActionItem {
  kind: "replied" | "asked" | "failed" | "missing" | "ready" | "emails";
  /** Null for the emails nobody has sorted yet. */
  file: FileRow | null;
  /** What it needs, in a few words. */
  text: string;
}

/** Enough for a morning. The rest is one click away. */
const MOST_ACTIONS = 5;

/** People wait for the first two, so they share the top. */
const ORDER = [["replied", "asked"], ["failed"], ["missing"], ["ready"]] as const;

const firstName = (name: string | null) => name?.split(" ")[0] ?? "The underwriter";

function kindOf({ status, details }: FileRow): ActionItem["kind"] | null {
  if (status === "failed") return "failed";
  if (status !== "needs_information" && status !== "ready_to_send") return null;
  return details?.news ?? (status === "ready_to_send" ? "ready" : "missing");
}

function textFor(kind: ActionItem["kind"], { status, details, people }: FileRow): string {
  const needs = status === "ready_to_send" ? "Ready to send" : (details?.firstGap ?? "Some details are missing.");
  if (kind === "replied") return `The broker replied. ${needs}`;
  if (kind === "asked") return `${firstName(people.senior ?? people.underwriter)} asked a question`;
  return kind === "failed" ? "Couldn't be prepared" : needs;
}

/** What the assistant should do next, in order. Within each kind, the soonest reply date comes first. */
export function actionsFor(files: readonly FileRow[], otherEmails: number): ActionItem[] {
  const open = files.toSorted((a, b) => a.deadline.localeCompare(b.deadline) || a.reference.localeCompare(b.reference));
  const listed = ORDER.flatMap((kinds) =>
    open.flatMap((file): ActionItem[] => {
      const kind = kindOf(file);
      return kind && (kinds as readonly string[]).includes(kind) ? [{ kind, file, text: textFor(kind, file) }] : [];
    }),
  );
  const emails: ActionItem[] = otherEmails
    ? [{ kind: "emails", file: null, text: otherEmails === 1 ? "1 other email to sort" : `${otherEmails} other emails to sort` }]
    : [];
  return [...listed, ...emails].slice(0, MOST_ACTIONS);
}
