import Link from "next/link";
import { CORE_INSTRUCTIONS } from "@/agents/instructions";
import { categoryOf, explainRule, type Guide, RULE_IDS, type RuleCategory } from "@/domain/guide";
import { formatMoment } from "@/domain/working-time";
import type { listRules, previewRules } from "@/server/rules/versions";
import { More } from "./file/parts";
import { RestoreVersion } from "./rule-actions";
import { ChangeButton } from "./send-form";
import { GroupBadge } from "./status-badge";
import { Badge } from "./ui/badge";
import { Table, TableCell, TableHeader, TableRow } from "./ui/table";
import { Tabs } from "./ui/tabs";

type Listed = Awaited<ReturnType<typeof listRules>>;
type Version = Listed["guides"][number];
type Preview = Awaited<ReturnType<typeof previewRules>>;

const CATEGORIES: { category: RuleCategory; title: string; about: string }[] = [
  { category: "appetite", title: "What we cover", about: "Outside these, the answer is likely a decline." },
  { category: "referral", title: "When to think about referring", about: "An underwriter can still quote these." },
  { category: "judgment", title: "What needs a closer look", about: "These don't stop a quote. An underwriter weighs them up." },
  { category: "clearance", title: "Checks on the business and the broker", about: "Done before anyone quotes." },
  { category: "completeness", title: "What we need from the broker", about: "Without these, the assistant asks the broker." },
  { category: "contradiction", title: "What has to match", about: "When it doesn't, a person settles it." },
];

function RuleList({ guide }: { guide: Guide }) {
  return (
    <div className="grid gap-x-12 gap-y-8 lg:grid-cols-2">
      {CATEGORIES.map(({ category, title, about }) => (
        <section key={category} aria-labelledby={`rules-${category}`} className="grid content-start gap-2">
          <h2 id={`rules-${category}`} className="text-xl font-semibold">
            {title}
          </h2>
          <p className="text-sm text-ink-muted">{about}</p>
          <dl className="divide-y divide-line border-y border-line">
            {RULE_IDS.filter((id) => categoryOf(id) === category).map((id) => (
              <div key={id} className="grid gap-1 py-3">
                <dt className="font-medium">{guide.rules[id].title}</dt>
                <dd className="max-w-prose">{explainRule(guide, id)}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}

function Guidance({ text }: { text: string }) {
  return (
    <div className="grid gap-8">
      <section aria-labelledby="guidance" className="grid gap-2">
        <h2 id="guidance" className="text-xl font-semibold">
          Tarnfield&apos;s guidance
        </h2>
        <p className="max-w-prose text-sm text-ink-muted">
          The Analyst, the Checker and the Drafter follow this. It can&apos;t change a rule, a limit or who decides. In this version it can be read here, but not edited.
        </p>
        <p className="max-w-prose whitespace-pre-line">{text}</p>
      </section>
      <section aria-labelledby="core" className="grid gap-2">
        <h2 id="core" className="text-xl font-semibold">
          What each agent is always told
        </h2>
        <p className="max-w-prose text-sm text-ink-muted">These are fixed. Only a new release of the product changes them.</p>
        <div className="border-b border-line">
          {CORE_INSTRUCTIONS.map(({ name, does, text: told }) => (
            <More key={name} title={`${name}: ${does.toLowerCase()}`}>
              <p className="max-w-prose text-sm whitespace-pre-line">{told}</p>
            </More>
          ))}
        </div>
      </section>
    </div>
  );
}

const STATUS = {
  draft: { tone: "warn", text: "Waiting for approval" },
  approved: { tone: "info", text: "Approved, not in use yet" },
  published: { tone: "good", text: "In use" },
  retired: { tone: "neutral", text: "Used before" },
  rejected: { tone: "neutral", text: "Rejected" },
} as const;

function Versions({ guides, canRestore }: { guides: Version[]; canRestore: boolean }) {
  return (
    <Table caption="Every version of the rules, newest first">
      <thead>
        <tr>
          <TableHeader>Version</TableHeader>
          <TableHeader>Status</TableHeader>
          <TableHeader>Reason</TableHeader>
          <TableHeader>Written by</TableHeader>
          <TableHeader>Approved by</TableHeader>
          <TableHeader>In use from</TableHeader>
          {canRestore && <TableHeader>Actions</TableHeader>}
        </tr>
      </thead>
      <tbody>
        {guides.map(({ id, version, status, reason, draftedBy, approvedBy, publishedAt }) => (
          <TableRow key={id}>
            <TableCell>{version}</TableCell>
            <TableCell>
              <Badge tone={STATUS[status].tone}>{STATUS[status].text}</Badge>
            </TableCell>
            <TableCell className="max-w-prose min-w-48 wrap-anywhere">{reason}</TableCell>
            <TableCell>{draftedBy ?? "Set up with the product"}</TableCell>
            <TableCell>{approvedBy ?? (status === "draft" ? "Not yet" : "Nobody")}</TableCell>
            <TableCell className="whitespace-nowrap">{publishedAt ? formatMoment(publishedAt) : "Not used"}</TableCell>
            {canRestore && <TableCell>{status === "retired" && <RestoreVersion id={id} version={version} />}</TableCell>}
          </TableRow>
        ))}
      </tbody>
    </Table>
  );
}

function Effect({ preview: { filesChecked, files } }: { preview: Preview }) {
  const total = filesChecked === 1 ? "1 file" : `${filesChecked} files`;
  if (files.length === 0) return <p>We tried this on {total}. None would move to a different group.</p>;
  return (
    <div className="grid gap-2">
      <p>
        We tried this on {total}. {files.length === 1 ? "1 would" : `${files.length} would`} move to a different group:
      </p>
      <ul className="divide-y divide-line border-y border-line">
        {files.map(({ id, reference, before, after, keepsItsRules }) => (
          <li key={id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
            <span className="font-medium">{reference}</span>
            <span className="text-ink-muted">from</span>
            <GroupBadge group={before} />
            <span className="text-ink-muted">to</span>
            <GroupBadge group={after} />
            {keepsItsRules && <span className="basis-full text-sm text-ink-muted">Already with an underwriter or decided, so it keeps the rules it had.</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The change that waits, with what it would do, so a person can judge it before they say yes. */
function WaitingChange({ version, preview, canApprove, canPublish }: { version: Version; preview: Preview; canApprove: boolean; canPublish: boolean }) {
  const approved = version.status === "approved";
  return (
    <section aria-labelledby="waiting" className="grid gap-4 rounded border border-warn bg-surface p-4">
      <div className="grid gap-1">
        <h2 id="waiting" className="text-xl font-semibold">
          {approved ? "An approved change isn't in use yet" : "A rule change is waiting for approval"}
        </h2>
        <p className="max-w-prose wrap-anywhere">{version.reason}</p>
        <p className="text-sm text-ink-muted">
          Written by {version.draftedBy}, {formatMoment(version.draftedAt)}
          {approved && `. Approved by ${version.approvedBy}`}
        </p>
      </div>
      <dl className="divide-y divide-line border-y border-line">
        {preview.differences.map(({ ruleId, title, before, after }) => (
          <div key={ruleId} className="grid gap-1 py-3">
            <dt className="font-medium">{title}</dt>
            <dd>
              <span className="text-ink-muted">Now: </span>
              {before}
            </dd>
            <dd>
              <span className="text-ink-muted">New: </span>
              {after}
            </dd>
          </div>
        ))}
      </dl>
      <Effect preview={preview} />
      <div className="flex flex-wrap items-start gap-3">
        {approved
          ? canPublish && <ChangeButton path={`rules/${version.id}/publish`} label="Put into use" pendingLabel="Putting into use" variant="primary" />
          : canApprove && <ChangeButton path={`rules/${version.id}/approve`} label="Approve" pendingLabel="Approving" variant="primary" />}
        {canApprove && <ChangeButton path={`rules/${version.id}/reject`} label="Reject" pendingLabel="Rejecting" />}
        {!approved && !canApprove && <p className="text-sm">The Chief Underwriting Officer decides.</p>}
      </div>
    </section>
  );
}

export function Rules({
  rules: { guides, guidance },
  preview,
  can,
}: {
  rules: Listed;
  preview: Preview | null;
  can: { seeVersions: boolean; draft: boolean; approve: boolean };
}) {
  const published = guides.find(({ status }) => status === "published")!;
  const waiting = guides.find(({ status }) => status === "draft" || status === "approved");
  return (
    <div className="grid gap-6">
      {waiting && preview && <WaitingChange version={waiting} preview={preview} canApprove={can.approve} canPublish={can.approve || can.draft} />}
      {can.draft && !waiting && (
        <Link
          href="/rules/change"
          className="inline-flex min-h-10 items-center justify-self-start rounded border border-control-line bg-surface px-4 py-2 text-sm font-medium hover:bg-canvas"
        >
          Suggest a change
        </Link>
      )}
      <Tabs
        label="Rules and guidance"
        defaultValue="rules"
        tabs={[
          { value: "rules", label: "Rules", content: <RuleList guide={published.content} /> },
          { value: "guidance", label: "Agent guidance", content: <Guidance text={guidance.find(({ status }) => status === "published")!.content} /> },
          ...(can.seeVersions
            ? [{ value: "versions", label: "Versions", count: guides.length, content: <Versions guides={guides} canRestore={can.draft && !waiting} /> }]
            : []),
        ]}
      />
    </div>
  );
}
