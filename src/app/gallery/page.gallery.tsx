"use client";

import { useState, type ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, SidePanel } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { EmptyState, ErrorState, Loading, Skeleton } from "@/components/ui/states";
import { Table, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";

const options = [
  { value: "oh", label: "Ohio" },
  { value: "mi", label: "Michigan" },
  { value: "tx", label: "Texas", disabled: true },
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="grid gap-4">
      <h2 className="text-xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export default function Gallery() {
  const [clicks, setClicks] = useState(0);
  return (
    <AppShell>
      <div className="grid gap-10">
        <h1 className="text-2xl font-semibold">Component gallery</h1>
        <Section title="Button">
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setClicks(clicks + 1)}>Primary</Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="quiet">Quiet</Button>
            <Button disabled>Disabled</Button>
            <Button pendingLabel="Saving" onClick={() => setClicks(clicks + 1)}>
              Save
            </Button>
          </div>
          <p>Clicks: {clicks}</p>
        </Section>
        <Section title="Input">
          <Input label="Business name" />
          <Input label="Annual sales" hint="In US dollars" defaultValue="$14,000,000" />
          <Input label="Year built" error="Enter a four-digit year" defaultValue="19" />
          <Input label="Reference" disabled defaultValue="TL-1042" />
        </Section>
        <Section title="Textarea">
          <Textarea label="Reason" hint="This goes in the record" />
          <Textarea label="Conditions" error="Say what the condition is" />
          <Textarea label="Earlier note" disabled defaultValue="Roof inspected in 2024." />
        </Section>
        <Section title="Select">
          <Select label="State" placeholder="Choose a state" options={options} />
          <Select label="Second state" placeholder="Choose a state" options={options} defaultValue="oh" hint="Optional" />
          <Select label="Third state" placeholder="Choose a state" options={options} error="Choose a state" />
          <Select label="Fourth state" placeholder="Choose a state" options={options} disabled />
        </Section>
        <Section title="Table">
          <Table caption="Submissions">
            <thead>
              <tr>
                <TableHeader>Business</TableHeader>
                <TableHeader>Next step</TableHeader>
                <TableHeader className="text-right">Insured value</TableHeader>
              </tr>
            </thead>
            <tbody>
              <TableRow>
                <TableCell>Lakefront Self Storage</TableCell>
                <TableCell>
                  <Badge tone="good">Strong fit</Badge>
                </TableCell>
                <TableCell className="text-right">$9,200,000</TableCell>
              </TableRow>
              <TableRow selected>
                <TableCell>The Extraordinarily Long Named Manufacturing Company of Northern Ohio, Incorporated</TableCell>
                <TableCell>
                  <Badge tone="warn">Needs judgment</Badge>
                </TableCell>
                <TableCell className="text-right">$99,999,999</TableCell>
              </TableRow>
            </tbody>
          </Table>
        </Section>
        <Section title="Badge">
          <div className="flex flex-wrap gap-2">
            <Badge tone="good">Strong fit</Badge>
            <Badge tone="warn">Needs judgment</Badge>
            <Badge tone="bad">Likely decline</Badge>
            <Badge tone="info">Needs referral</Badge>
            <Badge tone="neutral">Closed</Badge>
          </div>
        </Section>
        <Section title="Tabs">
          <Tabs
            label="Queue"
            defaultValue="ready"
            tabs={[
              { value: "ready", label: "Ready to send", count: 2, content: <p>Two files are ready.</p> },
              { value: "waiting", label: "Waiting for broker", count: 0, content: <p>Nothing is waiting.</p> },
              { value: "other", label: "Other emails", disabled: true, content: null },
            ]}
          />
        </Section>
        <Section title="Dialog">
          <div>
            <Dialog
              title="Send this email?"
              description="It goes to the broker straight away."
              trigger={<Button variant="secondary">Open dialog</Button>}
              footer={
                <DialogClose asChild>
                  <Button>Send</Button>
                </DialogClose>
              }
            >
              <p>Please confirm the year the Akron building was built.</p>
            </Dialog>
          </div>
        </Section>
        <Section title="SidePanel">
          <div>
            <SidePanel title="Application, page 2" trigger={<Button variant="secondary">Open side panel</Button>}>
              <p>Line 14: Year built, 1961.</p>
            </SidePanel>
          </div>
        </Section>
        <Section title="EmptyState">
          <EmptyState title="No files are waiting" action={<Button variant="secondary">Refresh</Button>}>
            <p>Files appear here when a broker needs to reply.</p>
          </EmptyState>
        </Section>
        <Section title="ErrorState">
          <ErrorState title="The list didn't load" action={<Button variant="secondary">Try again</Button>}>
            <p>Your files are safe.</p>
          </ErrorState>
        </Section>
        <Section title="Skeleton">
          <Loading label="Loading submissions">
            <div className="grid gap-2">
              <Skeleton className="h-6 w-1/3" />
              <Skeleton />
            </div>
          </Loading>
        </Section>
      </div>
    </AppShell>
  );
}
