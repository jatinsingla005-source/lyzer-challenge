import clsx from "clsx";
import type { ReactNode } from "react";
import { type Report, reportOf } from "@/domain/report";
import type { FullView } from "@/domain/views";
import { formatMoment } from "@/domain/working-time";
import type { AuditLine } from "@/server/files/read";
import { AgentActivity, latestStep, SimilarCases } from "../file/advice";
import { RefreshWhilePreparing, Viewing } from "../file/live";
import { Conversation, Documents, Facts, More, Timeline } from "../file/parts";
import { Card } from "../ui/card";
import { Loading, Skeleton } from "../ui/states";
import { Tabs } from "../ui/tabs";
import { Building } from "./building";
import { ChangeResult } from "./changes";
import { Claims } from "./claims-chart";
import { KeyFigures } from "./figures";
import { ReportHeader } from "./header";
import { Concerns, Strengths } from "./points";
import { Rows } from "./rows";
import { Disaster, Missing, Noticed, Terms, WorstCase } from "./terms";

/** Two columns when there's room. One that has nothing to show gives its place to the other. */
const Pair = ({ children }: { children: ReactNode }) => (
  <div className="grid gap-4 empty:hidden xl:grid-cols-2 xl:*:only:col-span-2 xl:has-[>:empty]:*:col-span-2">{children}</div>
);
const Stack = ({ children }: { children: ReactNode }) => <div className="grid content-start gap-4 empty:hidden">{children}</div>;

/** What decides the case comes first: the figures, what speaks for and against it, and its claims. The details follow. */
function Sections({ file, report, listMissing, deciding }: { file: FullView; report: Report; listMissing: boolean; deciding: boolean }) {
  const business = (
    <Card title="Business" id="business">
      <Rows file={file} rows={report.business} extra={["Staff", "Annual sales", "Hazards on site", "Safety program"]} />
    </Card>
  );
  const building = <Building file={file} buildings={report.buildings} />;
  const worstCase = <WorstCase file={file} worstCase={report.worstCase} />;
  const terms = <Terms file={file} terms={report.terms} />;
  const disaster = <Disaster file={file} report={report} />;
  const rest = (
    <>
      {!deciding && worstCase}
      <Noticed file={file} />
    </>
  );
  return (
    <div className="grid gap-4">
      <KeyFigures file={file} figures={report.figures} />
      {listMissing && <Missing file={file} />}
      <Pair>
        <Strengths file={file} strengths={report.strengths} />
        {deciding ? worstCase : <Concerns file={file} report={report} />}
      </Pair>
      <Claims file={file} claims={report.claims} />
      {report.buildings.length > 1 ? (
        <>
          <Pair>
            {business}
            {terms}
          </Pair>
          {building}
          <Pair>
            {disaster}
            <Stack>{rest}</Stack>
          </Pair>
        </>
      ) : (
        <Pair>
          <Stack>
            {business}
            {terms}
            {rest}
          </Stack>
          <Stack>
            {building}
            {disaster}
          </Stack>
        </Pair>
      )}
    </div>
  );
}

/** Each change the assistant asked for, and what the agent did about it. */
function Changes({ file }: { file: FullView }) {
  if (!file.changes.length) return null;
  return (
    <Card title="Changes asked for" id="changes">
      <ol className="grid gap-4 text-sm">
        {file.changes.map((change) => (
          <li key={change.id} className="grid gap-1">
            <p className="font-medium wrap-anywhere">{change.text}</p>
            <p className="text-ink-muted">
              {change.by}, {formatMoment(change.at)}
            </p>
            <ChangeResult change={change} />
          </li>
        ))}
      </ol>
    </Card>
  );
}

const History = ({ file, record }: { file: FullView; record: readonly AuditLine[] | null }) => (
  <div className="grid gap-4">
    <Changes file={file} />
    <Card title="Emails and notes" id="conversation">
      <Conversation file={file} />
    </Card>
    <Card title="What happened" id="happened">
      <div>
        <More title="What the agents did">
          <AgentActivity file={file} />
        </More>
        {record && (
          <More title="The record">
            <Timeline lines={record} />
          </More>
        )}
      </div>
    </Card>
  </div>
);

function Preparing({ file }: { file: FullView }) {
  const step = latestStep(file);
  return (
    <div className="grid max-w-prose gap-4">
      <RefreshWhilePreparing />
      <Loading label="The agents are preparing this report">
        <div className="grid gap-3">
          {Array.from({ length: 5 }, (_, index) => (
            <Skeleton key={index} />
          ))}
        </div>
      </Loading>
      <p>The agents are preparing this report. This page updates by itself.{step && ` Latest step: ${step}.`}</p>
    </div>
  );
}

/** The report, with the reader's own part beside it. Below a laptop's width that part comes first. */
export function ReportPage({
  file,
  record,
  panel,
  bar,
  listMissing = true,
}: {
  file: FullView;
  record: readonly AuditLine[] | null;
  panel: ReactNode;
  /** For the person deciding: their buttons, in view all the way down. Their panel then lists the concerns. */
  bar?: ReactNode;
  /** Off when the panel already lists what's missing. */
  listMissing?: boolean;
}) {
  const working = file.status === "received" || file.status === "preparing";
  const report = reportOf(file);
  // Nothing was read, so there is no report yet. The papers are still here.
  const unread = file.facts.length === 0;
  return (
    <div className="grid gap-6">
      <Viewing fileId={file.id} />
      <ReportHeader file={file} report={report} working={working} />
      {working ? (
        <Preparing file={file} />
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <aside
            aria-label="Your part"
            className={clsx(
              "grid gap-6 rounded-card border border-line bg-surface p-5 lg:sticky lg:top-6 lg:col-start-2 lg:row-start-1 lg:overflow-y-auto",
              bar ? "lg:max-h-[calc(100dvh-8.5rem)]" : "lg:max-h-[calc(100dvh-3rem)]",
            )}
          >
            {panel}
          </aside>
          <div className="lg:col-start-1 lg:row-start-1">
            <Tabs
              label="Parts of the report"
              defaultValue={unread ? "papers" : "report"}
              tabs={[
                ...(unread ? [] : [{ value: "report", label: "Report", content: <Sections file={file} report={report} listMissing={listMissing} deciding={Boolean(bar)} /> }]),
                {
                  value: "papers",
                  label: "Papers",
                  content: (
                    <div className="grid gap-4">
                      <Card title="Documents" id="documents">
                        <Documents file={file} />
                      </Card>
                      <Card title="Everything we found" id="facts">
                        <Facts file={file} />
                      </Card>
                    </div>
                  ),
                },
                {
                  value: "cases",
                  label: "Past cases",
                  count: file.similarCases.length,
                  content: (
                    <Card title="Similar past cases" id="similar">
                      <SimilarCases file={file} />
                    </Card>
                  ),
                },
                { value: "history", label: "History", content: <History file={file} record={record} /> },
              ]}
            />
          </div>
        </div>
      )}
      {!working && bar}
    </div>
  );
}
