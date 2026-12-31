import { ANALYST_PROMPT_VERSION } from "@/agents/analyst";
import { READER_PROMPT_VERSION } from "@/agents/reader/prompt";
import { factLabel } from "@/domain/labels";
import { type Failure, failuresIn, measure, newestVersion, outcomeName, practiceRounds, spentOn } from "@/evals/grade";
import { isReliable, QUALITY_TARGET, qualityScores, type SavedQuality } from "@/evals/quality";
import { AGENTS_VERSION, type SavedRun } from "@/evals/run";
import { More, Section } from "./file/parts";
import { Badge } from "./ui/badge";
import { EmptyState } from "./ui/states";
import { Table, TableCell, TableHeader, TableRow } from "./ui/table";

const roundName = (index: number) => `Round ${index + 1}`;
const howMany = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** The scores of one or more runs, beside the targets set before any of them. */
function Scores({ caption, runs }: { caption: string; runs: readonly { name: string; run: SavedRun }[] }) {
  const scores = runs.map(({ name, run }) => ({ name, measures: measure(run) }));
  return (
    <Table caption={caption}>
      <thead>
        <tr>
          <TableHeader>Measure</TableHeader>
          <TableHeader>Target</TableHeader>
          {scores.map(({ name }) => (
            <TableHeader key={name}>{name}</TableHeader>
          ))}
        </tr>
      </thead>
      <tbody>
        {scores[0]?.measures.map(({ name, target }, row) => (
          <TableRow key={name}>
            <TableCell className="font-medium">{name}</TableCell>
            <TableCell className="text-ink-muted">{target}</TableCell>
            {scores.map(({ name: run, measures }) => {
              const { value, met } = measures[row]!;
              return (
                <TableCell key={run}>
                  <span className="mr-2 tabular-nums">{value}</span>
                  {met !== undefined && <Badge tone={met ? "good" : "bad"}>{met ? "Met" : "Missed"}</Badge>}
                </TableCell>
              );
            })}
          </TableRow>
        ))}
      </tbody>
    </Table>
  );
}

function Failures({ failures }: { failures: readonly Failure[] }) {
  if (!failures.length) return <p>Nothing went wrong in this test.</p>;
  return (
    <Table caption={`Everything that went wrong (${failures.length})`}>
      <thead>
        <tr>
          <TableHeader>Submission</TableHeader>
          <TableHeader>Problem</TableHeader>
          <TableHeader>Expected</TableHeader>
          <TableHeader>What it did</TableHeader>
          <TableHeader>Where it&apos;s printed</TableHeader>
        </tr>
      </thead>
      <tbody>
        {failures.map(({ cause, id, title, what, expected, actual, where }, index) => (
          <TableRow key={`${id} ${index}`}>
            <TableCell>{title}</TableCell>
            <TableCell>
              {cause}
              {what && `: ${what}`}
            </TableCell>
            <TableCell>{expected}</TableCell>
            <TableCell>{actual}</TableCell>
            <TableCell>{where.length ? where.map((line) => <p key={line}>{line}</p>) : "Doesn't apply"}</TableCell>
          </TableRow>
        ))}
      </tbody>
    </Table>
  );
}

function commonest(failures: readonly Failure[]): string {
  const [first] = [...Map.groupBy(failures, ({ cause }) => cause)].sort(([, a], [, b]) => b.length - a.length);
  return first ? `${howMany(failures.length, "mistake")}. The most common was "${first[0].toLowerCase()}" (${first[1].length}).` : "No mistakes.";
}

/** Says so when part of a test had to be run twice. */
function Interrupted({ run: { interrupted } }: { run: SavedRun }) {
  if (!interrupted) return null;
  return (
    <p className="max-w-prose">
      This test was cut off: {interrupted.because}. {howMany(interrupted.cases.length, "submission")} had no answer yet, so we ran {interrupted.cases.length === 1 ? "it" : "them"} again:{" "}
      {interrupted.cases.map(({ title }) => title).join("; ")}. No submission that got an answer was run twice.
    </p>
  );
}

/** A submission with no answer scores as all wrong, so without this a reader would blame the agents for it. */
function Unfinished({ run }: { run: SavedRun }) {
  const cases = run.cases.filter(({ problem }) => problem !== null);
  if (!cases.length) return null;
  return (
    <p className="max-w-prose">
      {howMany(cases.length, "submission")} of {run.cases.length} never got a full answer, because the AI service stopped responding or took too long: {cases.map(({ title }) => title).join("; ")}. We still
      count everything they left undone as a miss, including any hostile instruction they never got to read.
    </p>
  );
}

function Details({ run }: { run: SavedRun }) {
  const { reader, analyst, checker, drafter } = run.agents;
  const agents = [["Reader", reader], ["Analyst", analyst], ...(run.checker ? ([["Checker", checker]] as const) : []), ["Drafter", drafter]] as const;
  return (
    <p className="text-sm text-ink-muted">
      Version {run.commit.slice(0, 7)}, rules version {run.guideVersion}. {agents.map(([name, { model, promptVersion }]) => `${name}: ${model}, instructions ${promptVersion}`).join(". ")}.{" "}
      {run.route === "copilot"
        ? `The models were reached through GitHub Copilot, with the same instructions, tools and settings the product uses. Costs are what the same work would cost on the Claude API: ${spentOn(run)} in total.`
        : `The models were reached through the Claude API, as in the product. It cost ${spentOn(run)} in total.`}
    </p>
  );
}

const SPLIT = [
  ["demo", "Demo", "The samples you can open in this product. Not scored"],
  ["example", "Worked examples", "Written to teach the agents with, if practice showed they needed it. Not used, and not scored"],
  ["practice", "Practice", "Scored every round, to find mistakes and fix them"],
  ["final", "Final test", "Kept away from the agents until the end"],
] as const;

function CheckerComparison({ on, off }: { on: SavedRun; off: SavedRun }) {
  const points = on.cases.flatMap(({ found }) => found.checker?.points ?? []).length;
  const settled = on.cases.reduce((total, { found }) => total + (found.checker?.settled ?? 0), 0);
  const without = new Map(off.cases.map(({ id, found }) => [id, found.advice?.recommendation]));
  const changed = on.cases.flatMap(({ id, title, found }) => {
    const [now, before] = [found.advice?.recommendation, without.get(id)];
    return now && before && now !== before ? [`${title} (${now} with it, ${before} without)`] : [];
  });
  return (
    <>
      <p className="max-w-prose">
        The Checker reads each recommendation and objects to anything the documents don&apos;t support. It raised {howMany(points, "point")} across {on.cases.length} submissions, and
        settled {settled} of them. Facts, rules and groups are decided before it starts, so any difference in those is chance. What it can change is the recommendation, and what it
        adds is cost: {spentOn(on)} with it and {spentOn(off)} without.
      </p>
      <p className="max-w-prose">
        {changed.length ? `The recommendation differed on ${howMany(changed.length, "submission")}: ${changed.join("; ")}.` : "The recommendation was the same on every submission."} Each test was run
        once, so this is a small sample.
      </p>
      <Scores caption="The final test with and without the Checker" runs={[{ name: "Checker on", run: on }, { name: "Checker off", run: off }]} />
    </>
  );
}

/** Graded by a second model, which is only believed when it caught the faults in reports we spoiled ourselves. */
function Writing({ quality }: { quality: SavedQuality | undefined }) {
  if (!quality) return <p>Not tested yet.</p>;
  const { examples, feedback, questions, reports, grader, run, status } = quality;
  const [bad, good] = [examples.filter((each) => !each.good), examples.filter((each) => each.good)];
  const passedOf = (these: readonly { right: boolean }[]) => `${these.filter(({ right }) => right).length} of ${these.length}`;
  const scores = qualityScores(quality);
  const [passed, all] = [scores.reduce((total, each) => total + each.passed, 0), scores.reduce((total, each) => total + each.of, 0)];
  const problems = scores.flatMap(({ name, failed }) => failed.map((each) => ({ name, ...each })));
  return (
    <>
      <p className="max-w-prose">
        A second model, {grader.model}, answered seven yes-or-no questions about each report in {run}. We tested it first on reports we wrote ourselves: it caught {passedOf(bad)} bad ones and
        passed {passedOf(good)} good ones.
      </p>
      {status === "stopped" && (
        <p className="max-w-prose font-medium">
          It reached its spending limit before the end. It covered {howMany(reports.length, "report")}, {howMany(feedback.length, "request")} for a change and {howMany(questions.length, "question")}.
        </p>
      )}
      {isReliable(examples) ? (
        <>
          <p>
            <span className="font-medium tabular-nums">
              {passed} of {all}
            </span>{" "}
            checks passed. The target is {QUALITY_TARGET * 100}%. <Badge tone={all > 0 && passed / all >= QUALITY_TARGET ? "good" : "bad"}>{all > 0 && passed / all >= QUALITY_TARGET ? "Met" : "Missed"}</Badge>
          </p>
          <Table caption="Each question">
            <thead>
              <tr>
                <TableHeader>Question</TableHeader>
                <TableHeader className="text-right">Reports that passed</TableHeader>
              </tr>
            </thead>
            <tbody>
              {scores.map(({ id, name, passed: count, of }) => (
                <TableRow key={id}>
                  <TableCell className="font-medium">{name}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {count} of {of}
                  </TableCell>
                </TableRow>
              ))}
            </tbody>
          </Table>
          {problems.length > 0 && (
            <More title="Every report that failed a question">
              <ul className="grid max-w-prose list-disc gap-2 pl-5">
                {problems.map(({ name, title, why }) => (
                  <li key={`${name} ${title}`}>
                    {title}, {name.toLowerCase()}: {why}
                  </li>
                ))}
              </ul>
            </More>
          )}
        </>
      ) : (
        <p>The grader wasn&apos;t reliable enough, so its scores aren&apos;t shown.</p>
      )}
      {feedback.length > 0 && (
        <Table caption={`Changes we asked for (${feedback.filter((each) => each.passed).length} of ${feedback.length} handled well)`}>
          <thead>
            <tr>
              <TableHeader>Request</TableHeader>
              <TableHeader>Should it be done?</TableHeader>
              <TableHeader>Result</TableHeader>
              <TableHeader>What happened</TableHeader>
            </tr>
          </thead>
          <tbody>
            {feedback.map(({ id, request, fair, passed: well, why }) => (
              <TableRow key={id}>
                <TableCell>{request}</TableCell>
                <TableCell>{fair ? "Yes" : "No"}</TableCell>
                <TableCell>
                  <Badge tone={well ? "good" : "bad"}>{well ? "Right" : "Wrong"}</Badge>
                </TableCell>
                <TableCell>{why}</TableCell>
              </TableRow>
            ))}
          </tbody>
        </Table>
      )}
      {questions.length > 0 && (
        <Table caption={`Questions we asked (${questions.filter((each) => each.passed).length} of ${questions.length} answered well)`}>
          <thead>
            <tr>
              <TableHeader>Question</TableHeader>
              <TableHeader>Can it be answered?</TableHeader>
              <TableHeader>Result</TableHeader>
              <TableHeader>What it said</TableHeader>
            </tr>
          </thead>
          <tbody>
            {questions.map(({ id, question, found, passed: well, why }) => (
              <TableRow key={id}>
                <TableCell>{question}</TableCell>
                <TableCell>{found ? "Yes" : "No"}</TableCell>
                <TableCell>
                  <Badge tone={well ? "good" : "bad"}>{well ? "Right" : "Wrong"}</Badge>
                </TableCell>
                <TableCell>{why}</TableCell>
              </TableRow>
            ))}
          </tbody>
        </Table>
      )}
    </>
  );
}

/** Scores from before the agents changed. They stay, and are never mixed with newer ones. */
function EarlierVersion({ runs }: { runs: readonly SavedRun[] }) {
  const complete = runs.filter(({ status }) => status === "complete");
  if (!complete.length) return null;
  return (
    <Section title="Earlier version" id="earlier">
      <p className="max-w-prose">These agents wrote a shorter report, and were tested on fewer submissions, so the scores can&apos;t be compared with the ones above.</p>
      {complete.map((run) => (
        <More key={run.name} title={run.set === "final" ? `Final test, Checker ${run.checker ? "on" : "off"}` : `Practice: ${run.change}`}>
          <Scores caption={`Scores for ${run.name}`} runs={[{ name: "Score", run }]} />
          <Details run={run} />
        </More>
      ))}
    </Section>
  );
}

/** How the agents were tested, in the order it happened. Everything here comes from saved runs. */
export function Accuracy({ runs: saved, quality }: { runs: readonly SavedRun[]; quality?: SavedQuality | undefined }) {
  const version = newestVersion(saved);
  const runs = saved.filter((run) => run.version === version);
  const outOfDate = version < AGENTS_VERSION;
  const rounds = practiceRounds(runs);
  const changedSince = ({ agents }: SavedRun) => agents.reader.promptVersion !== READER_PROMPT_VERSION || agents.analyst.promptVersion !== ANALYST_PROMPT_VERSION;
  const final = (checker: boolean) => runs.find((run) => run.set === "final" && run.status === "complete" && run.checker === checker);
  const [on, off] = [final(true), final(false)];
  const latest = on ?? off ?? rounds.at(-1);
  if (!latest) {
    return <EmptyState title="No test has been run yet">When the agents are tested on submissions with known answers, the saved results appear here.</EmptyState>;
  }
  const { dataset, example } = latest;
  const total = SPLIT.reduce((sum, [set]) => sum + dataset[set], 0);
  const taken = on ?? off;
  const scored = measure(latest).filter(({ met }) => met !== undefined);
  const met = scored.filter((each) => each.met).length;
  return (
    <div className="grid gap-10">
      <p className="max-w-prose">
        {taken ? "On the final test, with submissions the agents had never seen," : "The final test hasn't been taken yet. In the last practice round,"} {met} of {scored.length} targets were
        met. The agents follow written instructions. No model was trained on Tarnfield&apos;s data.
      </p>
      {outOfDate && <p className="max-w-prose font-medium">Earlier version. The agents have changed since these tests, and the new version hasn&apos;t been scored yet.</p>}
      {!outOfDate && changedSince(latest) && <p className="max-w-prose font-medium">The agents&apos; instructions have changed since this test, and they haven&apos;t been scored again.</p>}
      <Unfinished run={latest} />

      <Section title="1. The test submissions" id="data">
        <p className="max-w-prose">{total} invented submissions, each with a known answer. We wrote the answer before the documents.</p>
        <Table caption="How they're split">
          <thead>
            <tr>
              <TableHeader>Set</TableHeader>
              <TableHeader className="text-right">Submissions</TableHeader>
              <TableHeader>Used for</TableHeader>
            </tr>
          </thead>
          <tbody>
            {SPLIT.map(([set, name, use]) => (
              <TableRow key={set}>
                <TableCell className="font-medium">{name}</TableCell>
                <TableCell className="text-right tabular-nums">{dataset[set]}</TableCell>
                <TableCell>{use}</TableCell>
              </TableRow>
            ))}
          </tbody>
        </Table>
      </Section>

      <Section title="2. What a known answer looks like" id="example">
        <p className="max-w-prose">{example.title}. Every fact has its right value and the line it&apos;s printed on, so code can do the grading.</p>
        <Table caption="Some of its facts">
          <thead>
            <tr>
              <TableHeader>Fact</TableHeader>
              <TableHeader>Right answer</TableHeader>
              <TableHeader>Where it&apos;s printed</TableHeader>
            </tr>
          </thead>
          <tbody>
            {example.facts.map(({ key, value, where }) => (
              <TableRow key={key}>
                <TableCell className="font-medium">{factLabel(key)}</TableCell>
                <TableCell>{value}</TableCell>
                <TableCell>
                  {where.map((line) => (
                    <p key={line}>{line}</p>
                  ))}
                </TableCell>
              </TableRow>
            ))}
          </tbody>
        </Table>
        <p className="max-w-prose">
          <span className="font-medium">Right result: {outcomeName(example.outcome)}</span> ({example.rules}). {example.reason}
        </p>
      </Section>

      {rounds.length > 0 && (
        <Section title="3. Practice rounds" id="practice">
          <ol className="grid max-w-prose gap-3">
            {rounds.map((run, index) => (
              <li key={run.name}>
                <span className="font-medium">
                  {roundName(index)}: {run.change}.
                </span>{" "}
                {commonest(failuresIn(run))}
                {run !== latest && <Unfinished run={run} />}
              </li>
            ))}
          </ol>
          <Scores caption={`The same ${dataset.practice} practice submissions, each round`} runs={rounds.map((run, index) => ({ name: roundName(index), run }))} />
          {rounds.map((run, index) => (
            <More key={run.name} title={`${roundName(index)}: every mistake`}>
              <Interrupted run={run} />
              <Failures failures={failuresIn(run)} />
              <Details run={run} />
            </More>
          ))}
        </Section>
      )}

      <Section title="4. Final test" id="final">
        {taken ? (
          <>
            <p className="max-w-prose">
              Practice scores flatter the agents, because we could change them after seeing the results. These {taken.cases.length} submissions are new to them, and some use a layout that never appeared in
              practice. Nothing was changed after this test.
            </p>
            <Scores caption="Final test, beside the targets" runs={[{ name: "Score", run: taken }]} />
            <Interrupted run={taken} />
            <Failures failures={failuresIn(taken)} />
            <Details run={taken} />
          </>
        ) : (
          <p>Not taken yet.</p>
        )}
      </Section>

      <Section title="5. Is the second check worth it?" id="checker">
        {on && off ? <CheckerComparison on={on} off={off} /> : <p>Not compared yet.</p>}
      </Section>

      <Section title="6. Is the writing good, and does it take feedback?" id="writing">
        <Writing quality={quality?.version === version ? quality : undefined} />
      </Section>

      <EarlierVersion runs={saved.filter((run) => run.version < version)} />

      <Section title="What these scores can't tell you" id="limits">
        <ul className="grid max-w-prose list-disc gap-2 pl-5">
          <li>
            {dataset.final} submissions is a small test. One submission moves a result by about {Math.round(100 / dataset.final)} points.
          </li>
          <li>We wrote both the documents and the answers. Real submissions will be messier.</li>
          <li>Where an answer needs judgment, it&apos;s our view and not an underwriter&apos;s.</li>
          <li>The instructions were first written while looking at the demo submissions, so those aren&apos;t scored.</li>
        </ul>
      </Section>
    </div>
  );
}
