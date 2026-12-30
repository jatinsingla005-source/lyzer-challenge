"use client";

import { useState } from "react";
import { formatMoment } from "@/domain/working-time";
import type { listOtherEmails } from "@/server/files/sorting";
import { FormDialog } from "./file/forms";
import { Problem, useClick, useRequest } from "./request";
import { Button } from "./ui/button";
import { Select } from "./ui/select";

type OtherEmail = Awaited<ReturnType<typeof listOtherEmails>>[number];
export type OpenFile = { id: string; name: string };

function Email({ email, files }: { email: OtherEmail; files: readonly OpenFile[] }) {
  const { send, running, problem, setProblem } = useRequest();
  const click = useClick();
  const [fileId, setFileId] = useState<string>();
  const sort = async (input: { as: "submission" | "done" } | { as: "attach"; fileId: string }) => {
    const sorted = await send(input.as, `emails/${email.id}/sort`, { requestId: click.current(), input });
    if (sorted) click.done();
    return sorted !== null;
  };
  return (
    <li className="grid gap-3 py-4">
      <div>
        <h3 className="font-medium wrap-anywhere">{email.subject}</h3>
        <p className="text-sm text-ink-muted wrap-anywhere">
          {email.fromName}, {email.fromEmail} · {formatMoment(email.at)}
          {email.attachments.length > 0 && ` · ${email.attachments.join(", ")}`}
        </p>
      </div>
      <p className="max-w-prose text-sm whitespace-pre-line wrap-anywhere">{email.text}</p>
      <div className="flex flex-wrap gap-3">
        <Button variant="secondary" pendingLabel={running === "submission" ? "Starting" : undefined} onClick={() => void sort({ as: "submission" })}>
          It&apos;s a new submission
        </Button>
        {files.length > 0 && (
          <FormDialog
            title="Add this email to a file"
            description="The file is read again with this email in it."
            trigger={<Button variant="secondary">Add it to a file</Button>}
            submit="Add it"
            pendingLabel="Adding"
            problem={problem}
            running={running === "attach"}
            onSubmit={async () => {
              if (fileId) return sort({ as: "attach", fileId });
              setProblem("Choose a file first.");
              return false;
            }}
          >
            <Select label="File" placeholder="Choose a file" options={files.map(({ id, name }) => ({ value: id, label: name }))} value={fileId ?? ""} onValueChange={setFileId} />
          </FormDialog>
        )}
        <Button variant="quiet" pendingLabel={running === "done" ? "Saving" : undefined} onClick={() => void sort({ as: "done" })}>
          Nothing to do
        </Button>
      </div>
      <Problem>{problem}</Problem>
    </li>
  );
}

/** Emails that don't belong to a file. Nothing is thrown away until a person says so. */
export function OtherEmails({ emails, files }: { emails: readonly OtherEmail[]; files: readonly OpenFile[] }) {
  return (
    <ul className="divide-y divide-line border-y border-line">
      {emails.map((email) => (
        <Email key={email.id} email={email} files={files} />
      ))}
    </ul>
  );
}
