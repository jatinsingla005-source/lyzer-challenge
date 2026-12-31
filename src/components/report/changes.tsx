import type { ReportChange } from "@/domain/feedback";

const DID = { changed: "Changed", kept: "Kept", needs_source: "Needs a source" } as const;

/** What the agent did about each thing the assistant asked for. */
export const ChangeResult = ({ change: { problem, answers } }: { change: ReportChange }) => (
  <>
    {problem && <p className="text-bad">{problem}</p>}
    {answers.map(({ asked, did, why }) => (
      <p key={asked} className="wrap-anywhere">
        <span className="font-medium">{DID[did]}:</span> {why}
      </p>
    ))}
  </>
);
