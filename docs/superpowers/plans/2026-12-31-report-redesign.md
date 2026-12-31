# Report redesign: build plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax. Tick a box in the same commit as the work, so anyone can carry on from the last ticked step.

**Goal:** An agent writes a complete underwriting report, the assistant checks and improves it, and the underwriter decides from one dashboard.

**Architecture:** New facts go through the existing Reader, `verify` and `facts` table. Pure functions in `src/domain/report.ts` turn facts, rules and advice into one `Report` object, and both roles' pages draw it. Feedback and Ask reuse the existing agent loop, limits and audit trail.

**Tech stack:** Next.js 16, React 19, strict TypeScript, Tailwind 4, Drizzle and Postgres 18, pg-boss, Claude API, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-31-main-journey-redesign-design.md`. Read it first.

## Global constraints

- Node 26 or later: `export PATH="/opt/homebrew/bin:$PATH"`.
- Failing test first. Never weaken, skip or delete a test to make it pass.
- No agent can record a decision, send an email or send a file to an underwriter.
- Every displayed fact has a source or says "Not in the papers". Code does all arithmetic.
- `src/domain` is pure. Limits and lists of required details live in `data/guide`, never in code.
- Every query is limited to one workspace. Every state change writes an audit event in the same transaction.
- Never log document text, names, emails, questions or feedback. Never open or print an `.env` file.
- Paid work: **$10 in total** for the whole plan. Stop and ask before passing it. Record each spend in `PROGRESS.md`.
- The PDF and XLSX files of all existing samples and test papers stay the same, byte for byte.
- Commit messages end with the co-author line of whoever did the work.

## Review focus

1. A report with no premiums, no claims, or neither: the claims section stays readable and shows no "NaN%" or empty chart.
2. A long business name, 12 locations, or a 500-character description: nothing overlaps or pushes the decision out of view.
3. Two people act at once, such as Maya asking for a change while a broker's reply arrives: the newer input wins, and the person is told.
4. Feedback or a question containing instructions, a claimant's name, or a made-up fact: refused or masked.
5. A report prepared before this change: it opens, and leaves out the parts it doesn't have.

---

## Phase 1: facts and calculations (free)

### Task 1: New facts

**Files:** modify `src/domain/facts.ts`, `src/domain/labels.ts`, `src/domain/fact-list.ts`, `src/domain/merging.ts`; test `tests/unit/facts.test.ts`, `tests/unit/screens.test.ts`.

**Produces:** these keys pass `isFactKey`.

| Group | Keys |
| --- | --- |
| Business | `insured.startedYear`, `insured.employees`, `insured.description` |
| Risk answers | `risk.(safety\|flammables\|catastrophe\|declined)` = `yes` or `no`, and each with `Detail` added for its explanation |
| Terms | `terms.(deductible\|windAndHail\|valuation\|causesOfLoss\|coinsurance\|businessIncome)` |
| Price | `premium.expiring`, `premium.target` |
| Past policies | `policies.N.(start\|end\|insurer\|premium)` |
| Each location | `stories`, `roof`, `roofYear`, `wiring`, `plumbing`, `heating`, `protectionClass`, `hydrant`, `fireStation`, `alarms`, `exposures` |
| Each claim | `history.claims.N.(location\|description)` |

- Whole numbers: `startedYear`, `deductible`, `expiring`, `policies.N.premium`, `stories`, `roofYear`, `protectionClass`, claim `location`. Dates: `policies.N.start` and `.end`.
- `IN_OWN_WORDS` becomes a function `inOwnWords(key: string): boolean`, true for `insured.operations`, `insured.description`, `premium.target`, `risk.*Detail` and `history.claims.N.description`.
- `placeOf` gains the groups `terms` and `policy`. `factSections` shows them after the locations.

- [x] Tests: each key accepted, `policies.1.colour` refused, `risk.flammables` refuses "maybe", years refuse 1500, labels are plain words, sections stay in reading order.
- [x] Implement, run `npx vitest run tests/unit/facts.test.ts tests/unit/screens.test.ts`, commit.

### Task 2: Reading facts that run over several lines

**Files:** modify `src/agents/reader/verify.ts`, `src/agents/reader/prompt.ts` (schema only); test `tests/unit/reader.test.ts`.

**Produces:** a reading may have `through: string | null`, the last line ID when a value runs over several lines. Only keys where `inOwnWords(key)` is true may use it. At most eight lines, all in the same document and in order. Every line becomes a source.

- [x] Tests: a three-line description is joined with single spaces; a range over two documents, backwards, over eight lines, or on `insured.annualSales` is rejected; words not on the lines are rejected.
- [x] Implement, run the test, commit.

### Task 3: Answer keys for the new facts

**Files:** modify `src/domain/case-truth.ts`, `scripts/data/render/broker-papers.ts`, `src/evals/grade.ts`, `data/generated/demo/*/manifest.json` (generated); test `tests/unit/broker-papers.test.ts`, `tests/unit/evals.test.ts`.

- `correctFacts` adds the new facts for layouts D and E, for each document that prints them. The renderer prints them through `show(...)`, so the manifest records where each one is.
- `premium.target` is the text after "Target premium: " in `details.email`. `premium.expiring` is the amount after "expiring premium ".
- In grading, a fact in someone's own words is right when either text contains the other, ignoring case and spacing. Everything else must match exactly.
- [x] Tests: a perfect reading of all eight samples gives exactly the answer key; one wrong roof year is caught; checksums of every PDF and XLSX match the ones in git.
- [x] Implement, run `npm run data:generate` (check the name in `package.json`), confirm `git status` shows only manifests, commit.

### Task 4: Calculations

**Files:** create `src/domain/report-figures.ts`; test `tests/unit/report-figures.test.ts`.

```ts
export interface PolicyYear { year: number; start: IsoDate; premium: number | null; claims: number; running: boolean }
export interface Calculated { value: number; from: string[] }        // `from` is fact keys
export function policyYears(book: FactBook, asOf: IsoDate): PolicyYear[]            // oldest first
export function claimsToPremium(book: FactBook, asOf: IsoDate): Calculated | null   // whole percent
export function worstCaseLoss(book: FactBook): (Calculated & { locations: number[] }) | null
export function roofAge(book: FactBook, location: number, asOf: IsoDate): Calculated | null
```

- [x] Tests, using the eight answer keys: ratios are 17, 11, 0, 166, 20, 22, 73 and 8 percent in sample order; one missing premium gives `null`; no policies gives `[]`; a claim on a policy's start date counts in that policy and one on its end date in the next; two locations at one address are added together; a missing building value gives `null`.
- [x] Implement, run the test, commit.

### Task 5: Missing details

**Files:** create `data/guide/report-details-v1.json`, `src/domain/missing-details.ts`; modify `src/domain/query.ts` (phrases); test `tests/unit/missing-details.test.ts`.

```ts
export interface MissingDetail { key: string; text: string; ask: string }   // for the page, and for the email
export function missingDetails(facts: readonly Fact[], list: ReportDetails): MissingDetail[]
```

- The list: `premium.target`, `terms.deductible`, `policies` (five years of premiums), `risk.catastrophe`, and for each location `roofYear`, `wiring`, `alarms`. "Original" in a location's papers counts as an answer for the roof year.
- Several locations missing the same thing make one line, such as "Roof year for Akron and Toledo".
- [x] Tests: a complete sample gives `[]`; each item missing gives one plain sentence; three locations are grouped; a disputed fact isn't missing.
- [x] Implement, run the test, commit.

### Task 6: Eight new test submissions

**Files:** create `data/cases/practice/practice-17…20-*.json`, `data/cases/final/final-17…20-*.json` and their generated papers; modify `tests/unit/cases.test.ts` counts.

- Practice: one clean, one missing two small details, one with a fire and weather claims, one with four locations. Final: the same four kinds, with different businesses, brokers, states and wording. Layout D for practice, E for final.
- [x] Tests: the case checks pass, every rule result matches the answer key when the rules run on the correct facts, and no name is shared with another case.
- [x] Generate, run `npx vitest run tests/unit/cases.test.ts tests/unit/generated-files.test.ts`, commit.

---

## Phase 2: agents and evals (paid)

### Task 7: Reader instructions

**Files:** modify `src/agents/reader/prompt.ts` (`reader-3`), `src/agents/reader/verify.ts` (spreadsheet fields); test `tests/unit/reader.test.ts`.

- Lists the new facts, the `through` rule, and what to leave alone: a deductible offered in an email isn't `terms.deductible`, and any other question answered "Yes" goes under `unclear`.
- Spreadsheet `fields` may also use `stories`, `protectionClass`, `roof` and `roofYear`. One column may give two fields.
- [x] Tests, implement, commit.

### Task 8: Analyst and Checker

**Files:** modify `src/agents/analyst.ts` (`analyst-2`), `src/agents/checker.ts` (`checker-2`), `src/agents/brief.ts`, `src/domain/views.ts`, `src/server/database/schema.ts` and a new migration, `src/server/files/analysis.ts`; test `tests/unit/agents.test.ts`, `tests/integration/analysis.test.ts`.

```ts
interface Claim { text: string; sources: string[] }
interface Advice {
  finding: string;                       // 20 words
  recommendation: "quote" | "decline" | "refer";
  condition: Claim | null;               // 25 words
  reasons: Claim[];                      // exactly 2, 25 words each
  strengths: Claim[];                    // 0 to 3, 10 words each
  concerns: { severity: Severity; title: string; text: string; sources: string[] }[]; // title 8 words, up to 4 unless high
  claimsPattern: Claim | null;           // 25 words, null when there are no claims
  disaster: Claim | null;                // 25 words
}
```

- New nullable columns on `recommendations`: `condition`, `strengths`, `claims_pattern`, `disaster`, `feedback`. A concern saved before this has no title, and its text is shown alone.
- The brief gains the calculated figures from Task 4 and the missing details from Task 5.
- [x] Tests: each word limit, a strength with no source, a condition on a decline, a pattern when there are no claims, an old recommendation still opens.
- [x] Implement, commit.

### Task 9: Feedback

**Files:** create `src/agents/feedback.ts`, `src/server/files/feedback.ts`, `src/domain/feedback.ts`; modify `src/domain/permissions.ts` (`request_change`), the action route, the job queue; test `tests/unit/agents.test.ts`, `tests/integration/feedback.test.ts`.

```ts
export function reviseFromFeedback(call: AgentCall, group: Group, current: Advice, feedback: string): Promise<Revision>
// Revision.answers: { point: number; did: "changed" | "kept" | "needs_source"; why: string }[]
```

- Only the assistant, only in `ready_to_send`, 1,000 characters, five times for each preparation. It runs as a job. The file's status doesn't change, and `updatingSince` marks it as being updated.
- Feedback is masked like document text, then sent inside `<assistant_feedback>`. `adviceProblems` still decides what's allowed.
- "Send to underwriter" is refused while an update runs. A broker reply during an update stops it.
- [x] Tests: allowed roles and statuses, the sixth request, a new fact gives `needs_source`, asking for "quote" when a referral rule failed is refused, a failed run keeps the old version, versions and audit events are saved, no feedback text in the logs.
- [x] Implement, commit.

### Task 10: Incomplete reports

**Files:** modify `src/server/files/correspondence.ts`, `src/server/files/read.ts`, `src/domain/views.ts` (`missing: MissingDetail[]`); test `tests/integration/files.test.ts`.

- A held report's email asks for essential and smaller details together. A ready report with smaller details missing offers "Ask the broker", with the draft written by code.
- [x] Tests: both emails, the list reaches Maya and Daniel, a decline isn't chased, roles without full access get no list.
- [x] Implement, commit.

### Task 11: Evals

**Files:** create `src/evals/quality.ts`, `data/evals/scenarios/{feedback,bad-reports}.json`, `scripts/eval-quality.ts`; modify `src/evals/run.ts`, `src/evals/grade.ts`, `src/evals/runner.ts`, `src/components/accuracy.tsx`; test `tests/unit/evals.test.ts`.

- Quality checklist, each answered yes or no with a reason, by `claude-opus-5-6`: covers what matters most; reasons follow from the facts; strengths are real; concerns are worth the underwriter's time; plain words; nothing repeated; the condition would fix the problem.
- Ten deliberately bad reports. The grader is used only if it catches at least nine and passes at least four of five good ones.
- Saved runs gain an agent version. Runs named before this stay valid and are labelled "Earlier version".
- [x] Tests: graders catch wrong answers, a run stops at its limit, unfair feedback counts as a failure when followed.
- [x] Implement, commit.

### Task 12: Practice and sample answers

- [ ] `npm run env:check`, then `npm run eval -- try practice-17-…` to see that everything connects.
- [ ] `npm run eval -- practice --limit 3 --change "Fuller reports"`. List failures by cause. Fix causes, not single cases.
- [ ] Quality and feedback evals, limit $1.50.
- [ ] `npm run data:record`, which stops at $6 by itself. Continue only if it ends with "Everything matches".
- [ ] Full test suite passes. Commit the runs, the answers and the spend.

---

## Phase 3: the look and the report

### Task 13: Tokens, menu and profile

**Files:** modify `src/app/globals.css`, `src/app/layout.tsx`, `src/components/app-shell.tsx`, `src/components/navigation.tsx`, `src/domain/navigation.ts`; create `src/components/profile-menu.tsx`; add `@fontsource-variable/dm-sans`; test `tests/e2e/foundations.spec.ts`, `tests/unit/screens.test.ts`.

- Token values are in the spec under "Look". Switching person is one request that signs in as them, then returns to the same report, or Home if they can't open it.
- [x] Tests: switching from a report keeps it open, switching to someone without access goes Home, keyboard use, axe at three widths. Implement, commit.

### Task 14: The report object

**Files:** create `src/domain/report.ts`; test `tests/unit/report.test.ts`.

**Produces:** `reportOf(file: FullView, asOf: IsoDate): Report`, holding every section in the spec's table in order. Each row is `{ label, text, sources, flag: string | null }`. A flag appears only when a failed rule or a concern cites that row's facts.

- [x] Tests: Kessler's rows and flags, five locations by value, no claims, no premiums, prepared by hand, an old recommendation, three or more serious concerns all shown. Implement, commit.

### Task 15: The report page

**Files:** create `src/components/report/{page,header,figures,building,claims-chart,points,terms,decision-panel}.tsx`; modify `src/app/submissions/[id]/page.tsx`; delete replaced parts of `src/components/file/{review,advice,decision}.tsx`; test `tests/e2e/report.spec.ts`, and update `delmar` and `handoffs`.

- Tabs: Report, Papers, Past cases, History. The panel is sticky from 1024px.
- [ ] Tests: decision buttons in view at 1280 × 800, under 300 words, every source opens, each state in the spec's "Deciding" paragraph, axe. Implement, look at it in the browser at three widths, commit.

### Task 16: Daniel's Home

**Files:** create `src/components/home/decisions.tsx`; modify `src/components/queue.tsx`, `src/components/demo.tsx`, `src/domain/decision-queue.ts` (`byRecommendation`); test `tests/unit/screens.test.ts`, `tests/e2e/handoffs.spec.ts`.

- [ ] Tests: column order, the fourth column, a first visit as Daniel isn't empty, switching from Maya doesn't fill it. Implement, commit.

---

## Phase 4: Maya's pages and Ask

### Task 17: Maya's Home and review panel

**Files:** create `src/components/home/assistant.tsx`, `src/components/report/assistant-panel.tsx`, `src/domain/action-list.ts` (`actionsFor(files: readonly FileRow[]): ActionItem[]`); test `tests/unit/screens.test.ts`, `tests/e2e/assistant.spec.ts`.

- [ ] Tests: order of actions, at most five, every status in the spec's table, requesting a change and then sending, "Incomplete report" shown to both people. Implement, commit.

### Task 18: Ask

**Files:** create `src/agents/answerer.ts`, `src/server/files/questions.ts`, `src/components/report/ask.tsx`, a `questions` table; modify `src/domain/permissions.ts` (`ask`); test `tests/unit/agents.test.ts`, `tests/integration/questions.test.ts`; add `data/evals/scenarios/questions.json`.

- Check the current Claude docs first. Tools are the read-only ones. An answer is `{ found: boolean, text, sources }`, and `found: false` always shows "That isn't in the papers."
- [ ] Tests: roles, 20 a day, masking, an invented figure rejected, an instruction in a document ignored, agents switched off. Implement. Run the 15 questions and save the samples' suggested answers, limit $1. Commit.

### Task 19: Reports, first screen, upload

- [ ] Filters show only statuses that have reports. Two starting cards and "Other roles". The upload line. The removals in the spec. Update the browser tests' wording without dropping what they check. Commit.

---

## Phase 5: final evals and full check

### Task 20

- [ ] Freeze the agents, then run `final` with and without the Checker, `--limit 2` each, and the quality evals on the result.
- [ ] Update `BUILD_PLAN.md` sections 4 to 8 and 12 and Appendix A, `.github/copilot-instructions.md`, `CLAUDE.md`, `README.md` and `PROGRESS.md`.
- [ ] `npm run verify` and `npm run secrets` pass in full.

## Phase 6: deploy

### Task 21

- [ ] Clean tree, everything pushed, `railway` linked to the right project. `npm run deploy`, without skipping a check.
- [ ] On the live site: start as Daniel, open Kessler, check sources, decide. Start as Maya, request a change, send a report. Upload one new submission.
