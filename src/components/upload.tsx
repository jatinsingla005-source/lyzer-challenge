"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { MAX_FILE_BYTES } from "@/parser/types";
import { Problem, useClick, useRequest } from "./request";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Select } from "./ui/select";
import { Textarea } from "./ui/textarea";

const NEW = "new";

const contentOf = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(new Error("unreadable"));
    reader.readAsDataURL(file);
  });

/** Stands in for an email arriving, for trying the product with your own invented files. */
export function UploadForm({ open }: { open: readonly { id: string; name: string }[] }) {
  const router = useRouter();
  const { send, running, problem, setProblem } = useRequest();
  const click = useClick();
  const [fields, setFields] = useState({ fromName: "", fromEmail: "", subject: "", text: "" });
  const [replyTo, setReplyTo] = useState(NEW);
  const [files, setFiles] = useState<File[]>([]);
  const set = (name: keyof typeof fields) => (event: { target: { value: string } }) => setFields({ ...fields, [name]: event.target.value });

  async function upload() {
    const tooBig = files.find(({ size }) => size > MAX_FILE_BYTES);
    if (tooBig) return setProblem(`${tooBig.name} is larger than 10 MB.`);
    let contents: { name: string; content: string }[];
    try {
      contents = await Promise.all(files.map(async (file) => ({ name: file.name, content: await contentOf(file) })));
    } catch {
      return setProblem("A file couldn't be read. Choose it again.");
    }
    const input = { ...fields, ...(replyTo === NEW ? {} : { replyTo }), files: contents };
    const received = await send<{ submissionId?: string }>("upload", "submissions", { requestId: click.current(), input });
    if (!received) return;
    click.done();
    router.push(received.submissionId ? `/submissions/${received.submissionId}` : "/");
  }

  return (
    <form
      noValidate
      className="grid max-w-prose gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void upload();
      }}
    >
      <p className="rounded border border-warn bg-warn-soft p-3">
        Use invented data only. What you add is sent to Claude, the AI model that reads it.
      </p>
      {open.length > 0 && (
        <Select
          label="What is it?"
          placeholder="Choose one"
          options={[{ value: NEW, label: "A new submission" }, ...open.map(({ id, name }) => ({ value: id, label: `A reply about ${name}` }))]}
          value={replyTo}
          onValueChange={setReplyTo}
        />
      )}
      <Input label="Broker's name" value={fields.fromName} onChange={set("fromName")} />
      <Input
        label="Broker's email address"
        type="email"
        hint="It must end in example.com, so nobody real is ever emailed."
        value={fields.fromEmail}
        onChange={set("fromEmail")}
      />
      <Input label="Subject" value={fields.subject} onChange={set("subject")} />
      <Textarea label="Email text" rows={6} value={fields.text} onChange={set("text")} />
      <label className="grid gap-1 text-sm font-medium">
        Files
        <span className="font-normal text-ink-muted">PDF, XLSX or TXT, up to 10 files of 10 MB each</span>
        <input
          type="file"
          multiple
          accept=".pdf,.xlsx,.txt"
          className="min-h-10 rounded border border-control-line bg-surface p-2 font-normal"
          onChange={(event) => setFiles([...(event.target.files ?? [])])}
        />
      </label>
      <div className="flex flex-wrap items-center gap-4">
        <Button type="submit" pendingLabel={running ? "Uploading" : undefined}>
          Upload
        </Button>
        <Problem>{problem}</Problem>
      </div>
    </form>
  );
}
