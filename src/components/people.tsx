"use client";

import { useState } from "react";
import { dollarsFrom } from "@/domain/amounts";
import { fullDollars } from "@/domain/labels";
import { type Role, ROLE_NAMES, ROLES } from "@/domain/people";
import { formatMoment } from "@/domain/working-time";
import type { listPeople } from "@/server/people/manage";
import { ChangeButton, ConfirmButton, ReasonForm, useChange } from "./send-form";
import { Badge } from "./ui/badge";
import { Input } from "./ui/input";
import { Select } from "./ui/select";
import { EmptyState } from "./ui/states";
import { Table, TableCell, TableHeader, TableRow } from "./ui/table";

type Listed = Awaited<ReturnType<typeof listPeople>>;
type Member = Listed["people"][number];

const limitOf = (limit: number | null) => (limit === null ? "None" : fullDollars(limit));

function ChangeAccess({ member }: { member: Member }) {
  const { change, running, problem, setProblem } = useChange();
  const [role, setRole] = useState<Role>(member.role);
  const [limit, setLimit] = useState(member.authorityLimit?.toLocaleString("en-US") ?? "");
  const [limitError, setLimitError] = useState<string>();
  return (
    <ReasonForm
      label="Change role or limit"
      name={`Change role or limit: ${member.name}`}
      title={`Change ${member.name}'s role or limit`}
      description="The Chief Underwriting Officer has to approve this. Nothing changes until then."
      submit="Ask for approval"
      running={running !== null}
      problem={problem}
      setProblem={setProblem}
      onSend={async (reason) => {
        const authorityLimit = role === "underwriter" ? dollarsFrom(limit) : null;
        const wrong = role === "underwriter" && authorityLimit === null;
        setLimitError(wrong ? "Enter whole dollars above zero, such as 25,000,000." : undefined);
        if (wrong) return false;
        return (await change(`people/${member.id}/access`, { role, authorityLimit, reason })) !== null;
      }}
    >
      <Select
        label="Role"
        placeholder="Choose a role"
        options={ROLES.map((value) => ({ value, label: ROLE_NAMES[value] }))}
        value={role}
        onValueChange={(value) => setRole(value as Role)}
      />
      {role === "underwriter" && (
        <Input
          label="Authority limit, in dollars"
          hint="The largest total insured value they can quote."
          inputMode="numeric"
          value={limit}
          error={limitError}
          onChange={(event) => setLimit(event.target.value)}
        />
      )}
    </ReasonForm>
  );
}

function Actions({ member, isYou }: { member: Member; isYou: boolean }) {
  if (isYou) return <span className="text-ink-muted">You can&apos;t change your own access</span>;
  return (
    <div className="flex flex-wrap items-start gap-2">
      <ChangeAccess member={member} />
      {!!member.openFiles && (
        <ConfirmButton
          path={`people/${member.id}/hand-over`}
          label="Hand over files"
          name={`Hand over files: ${member.name}`}
          title={`Hand over ${member.name}'s files`}
          description={`Their ${member.openFiles === 1 ? "open file goes" : `${member.openFiles} open files go`} to others with the same role, starting with whoever has the fewest.`}
          pendingLabel="Handing over"
        />
      )}
      {member.active ? (
        <ConfirmButton
          path={`people/${member.id}/deactivate`}
          label="Deactivate"
          name={`Deactivate: ${member.name}`}
          title={`Deactivate ${member.name}`}
          description="They're signed out, and can't sign in again until someone reactivates them. Their open files go to others with the same role. What they did stays in the record."
          pendingLabel="Deactivating"
        />
      ) : (
        <ChangeButton path={`people/${member.id}/reactivate`} label="Reactivate" name={`Reactivate: ${member.name}`} pendingLabel="Reactivating" />
      )}
    </div>
  );
}

const STATUS = {
  waiting: { tone: "warn", text: "Waiting for approval" },
  approved: { tone: "good", text: "Approved" },
  rejected: { tone: "neutral", text: "Rejected" },
} as const;

export function People({ people, changes, youId, canManage, canApprove }: Listed & { youId: string; canManage: boolean; canApprove: boolean }) {
  const waitingFirst = changes.toSorted((a, b) => Number(b.status === "waiting") - Number(a.status === "waiting"));
  return (
    <div className="grid gap-8">
      <Table caption={`${people.length} people`}>
        <thead>
          <tr>
            <TableHeader>Name</TableHeader>
            <TableHeader>Role</TableHeader>
            <TableHeader className="text-right">Authority limit</TableHeader>
            <TableHeader className="text-right">Open files</TableHeader>
            <TableHeader>Access</TableHeader>
            {canManage && <TableHeader>Actions</TableHeader>}
          </tr>
        </thead>
        <tbody>
          {people.map((member) => (
            <TableRow key={member.id}>
              <TableCell className="min-w-32 font-medium wrap-anywhere">{member.name}</TableCell>
              <TableCell>{member.roleName}</TableCell>
              <TableCell className="text-right">
                {member.authorityLimit !== null ? limitOf(member.authorityLimit) : member.role === "senior_underwriter" ? "No limit" : "Can't quote"}
              </TableCell>
              <TableCell className="text-right">{member.openFiles ?? 0}</TableCell>
              <TableCell>
                <Badge tone={member.active ? "good" : "neutral"}>{member.active ? "Active" : "Deactivated"}</Badge>
              </TableCell>
              {canManage && (
                <TableCell>
                  <Actions member={member} isYou={member.id === youId} />
                </TableCell>
              )}
            </TableRow>
          ))}
        </tbody>
      </Table>
      <section aria-labelledby="changes" className="grid gap-3">
        <h2 id="changes" className="text-xl font-semibold">
          Changes to roles and limits
        </h2>
        {waitingFirst.length === 0 ? (
          <EmptyState title="No changes yet">
            {canManage ? "Changes you ask for appear here, with the answer." : "Changes that need your approval appear here."}
          </EmptyState>
        ) : (
          <ul className="divide-y divide-line border-y border-line">
            {waitingFirst.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-4 py-4">
                <div className="grid min-w-0 flex-1 basis-80 gap-1">
                  <p className="font-medium wrap-anywhere">
                    {item.person}: {item.roleName}
                    {item.authorityLimit !== null && `, limit ${fullDollars(item.authorityLimit)}`}
                  </p>
                  <p className="max-w-prose wrap-anywhere">{item.reason}</p>
                  <p className="text-sm text-ink-muted">
                    Asked for by {item.requestedBy}, {formatMoment(item.at)}
                    {item.resolvedBy && `. ${STATUS[item.status].text} by ${item.resolvedBy}`}
                  </p>
                </div>
                {item.status === "waiting" && canApprove ? (
                  <div className="flex flex-wrap gap-2">
                    <ChangeButton path={`access-changes/${item.id}/approve`} label="Approve" name={`Approve: ${item.person}`} pendingLabel="Approving" variant="primary" />
                    <ChangeButton path={`access-changes/${item.id}/reject`} label="Reject" name={`Reject: ${item.person}`} pendingLabel="Rejecting" />
                  </div>
                ) : (
                  <Badge tone={STATUS[item.status].tone}>{STATUS[item.status].text}</Badge>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
