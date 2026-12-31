# Report redesign: decisions made while building

Each line says what was decided, why, and what it costs to change. The final review was a self-review, not a second reviewer.

## Setup

- work on branch redesign-main-journey in the main checkout, no worktree — it is already a separate branch and nobody else uses this checkout — cost if wrong: none, commits are on the branch

## Task 1

- roofYear is a year or the word "Original", so it isn't in isNumericKey — the papers print "Original" and the plan says that counts as an answer — cost if wrong: one validation branch
- label tests are in file-text.test.ts beside the fact-list tests, not screens.test.ts — cost: none

## Task 2

- `through` defaults to null in the schema, so answers recorded before this still load until Task 12 records new ones — cost if wrong: none after Task 12

## Task 3

- policies come only from the application's list (newest = 1), not the claims history's headings — the claims history can show a sixth term with no premium, which would block claims to premium — cost if wrong: add a source later
- a description counts as right when it holds at least half the printed text, contiguous — plain containment would pass one word — insured.operations keeps its exact match so old scores stay comparable

## Task 4

- a year's claims can be null, when the claims history or a claim's date or amount is missing — the plan had a plain number, which would have shown $0 for unknown — cost if wrong: one null check

## Task 5

- a business younger than five years is only asked for the years it existed — cost if wrong: one function
- four or more locations all missing the same thing are written "all 5 locations" — cost: none

## Task 6

- the new cases count as clean/judgment/above_authority, since a smaller missing detail changes no rule — two miss details (practice-18, final-18) — cost: none

## Task 7-11

- 13 tests that replay saved AI answers stay red until Task 12 re-records them (11 demo replays in analysis.test.ts, 1 in reading.test.ts, 1 in evals.test.ts) — changing the instructions always does this, and weakening them isn't allowed — cost if wrong: none, Task 12 must turn them green

## Task 8

- serious concerns don't count towards the limit of four — the spec says "More only if serious" — cost: none
- percentages an agent writes must have been shown to it, as amounts already must — cost if wrong: one regex
- code rejects wording that suggests a price — the user said never suggest a premium — cost if wrong: one regex

## Task 9

- requests live in their own change_requests table, not a feedback column on recommendations — a failed or stopped request has no version to sit on — cost if wrong: one extra table.
- answers carry "asked" (her request in short) instead of a point number — readable in the audit record — cost if wrong: a rename.
- a workspace gets 10 report changes a day, besides 5 per report — keeps demo visitors inside the spending limit — cost if wrong: change one number.
- an update that raises or clears a serious concern re-judges the file's group — quoting must still need the concern acknowledged — cost if wrong: the group could change after feedback.

## Task 10

- nobody is asked for smaller details when the group is likely_decline — spec says a decline isn't chased — cost if wrong: one line.
- the "Ask the broker" button for a ready report is drawn in Task 17 with Maya's new page; the draft and the server side exist now — avoids building the screen twice — cost if wrong: none, must not be forgotten in T17.
- the Drafter may use a normally banned word ("premium") only in the question whose item has it — found by the suite; otherwise its letter was always refused — cost if wrong: one filter.

## Task 11

- calculations aren't graded again in the evals — code works them out from graded facts and unit tests cover every case — cost if wrong: add one measure.
- the quality grader reads the answer key's facts, not the whole papers — cheaper, and code already checks sources — cost if wrong: it can't spot something important that isn't a fact.
- new version gets its own final test (final-2-checker-on/off); version 1's results stay on the page as "Earlier version" and are never mixed in — cost if wrong: naming.
- the optional "owner grades five reports" step isn't built — spec says "can also" — cost if wrong: one small command. Tell the user.

## Task 12

- the full practice run waits until the Ask agent exists (T18), because adding it changes the agents' hash and the final test would then demand a second paid practice run. Before that: single "try" runs and the grader's own test — cost if wrong: mistakes in the prompts are found later.

## Task 13

- "Sign out" stays in the name menu though the spec doesn't list it — a signed-in product needs a way out, and the first screen is only reachable that way — cost if wrong: remove one line.
- the "Reports" menu link comes with its page in Task 19, so no link leads nowhere meanwhile — cost: none.
- DM Sans has no even-width digits (measured), so digits 0-9 come from Inter through unicode-range — cost if wrong: one font-face.

## Task 14

- reportOf takes the file with its own asOf (arrival day, added to FileRecord) instead of a second argument — ages must match what the rules used — cost: none.
- the report gains "checks", the rules this submission doesn't meet — the spec's table leaves them out, but an underwriter must see them, also when there's no agent — cost if wrong: hide one list.
- minor concerns never raise an amber label; wind and hail deductible is shown once, under Disaster risk, not also under Terms — less noise — cost if wrong: one row.
- past weather claims are told by the agent's claims and disaster sentences, not sorted by code, since words such as "hail" would need a list — cost if wrong: add a list in data.

## Task 15

- key figures sit in the left column, not across the whole page — the decision panel then starts higher and stays in view on every tab — cost if wrong: move one component.
- "Terms wanted" sits under "Business", and secondary rows (staff, hazards, safety, alarms, size, use, fire service, neighbors), minor concerns and reader notes are folded, never when flagged — to cut words without dropping facts — cost if wrong: change one list.
- status and group badges and the progress steps are gone from the report; the panel says who has it — cost if wrong: add a badge back.

## Task 16

- senior underwriter keeps today's list and tabs; only Daniel gets columns — the design leaves the other four roles alone — cost if wrong: one switch case.
- "first visit" means the assistant was never signed in within this workspace (from the audit record), so Reset demo as Daniel also fills the desk — cost if wrong: one query.
- "With others" and "Finished" leave Daniel's Home; they return on the Reports page in Task 19 (search still finds them meanwhile) — must not ship without Task 19.

## Task 17

- the Reports page (/reports) and its menu link are built here, not in Task 19 — replacing Maya's tabs without it would have lost her lists — cost: none; Task 19 keeps the first screen, upload line and removals.
- other unsorted emails are a filter on Reports ("Other emails"), shown only when there are any — the design lists them as something to do but gives them no page — cost if wrong: move one component.
- a report on hold shows "On hold", and no "Every check passed" headline — cost if wrong: one line.
- Maya sees the agent's recommendation in her panel too, since she reviews it before sending — cost if wrong: remove one line.
- the first missing detail is worked out only for the five most pressing files and only for the assistant — each takes a few queries — cost: a sixth shows "Some details are missing."

## Task 18

- an answer also carries brokerMayKnow — the design offers "ask the broker" only when they'd know, and the plan's shape can't say so — cost if wrong: one field.
- the Answerer runs on Sonnet 5.6 at low effort (MODEL_ANSWERER can change it) — someone is waiting — cost if wrong: one setting.
- questions skip the limit on new reports a day, but keep the spending limit and their own 20 a day — a busy day mustn't silence the box — cost if wrong: one argument.
- the panel shows only the reader's own questions; everyone's are in History — cost if wrong: one filter.
- the 15 test questions prepare their three reports again instead of sharing the feedback test's, whose changes would alter the answers — cost: about three more reports a run.
- a reply that breaks its own format (schema_enforcement_failed) is asked for once more, for every agent — the current docs say resending can work; found the SDK hid the real reason a reply was cut off, fixed with tests — cost if wrong: one retry.

## Task 19

- "Other roles" unfolds on the first screen instead of leading to another page — one page fewer — cost if wrong: move one list.
- the hints on the empty lists of the senior underwriter and compliance lead stay, since the other four roles are left alone — cost if wrong: two sentences.

## Task 12

- accuracy tests can use the Claude API with --api, since Copilot lists no Claude models — the owner added a key for it and approved $10 — cost if wrong: one flag
- data:record now uses jlyzer_eval_dev, like the evals — on jlyzer_dev another running worker (Copilot worktree, old code) took the job and answered from old recordings — cost if wrong: one line. SPEND so far about $0.61 (try 0.228, grader 0.32, questions 0.065)
- Analyst limited to three small concerns (was four), analyst-3 — pages were long and repeated themselves, and Kessler was over 300 words — cost if wrong: one number. Next: record wave 1
- shorter limits (headline/condition/reason 14, strength/title 6, claims 15, disaster 14) and repeats removed from the page — Kessler's real report had 375 words against the design's 300 — cost if wrong: numbers in LIMITS
- no practice/final/quality run on analyst-4 — it needs at least $5.70 and the owner allowed $1.91 more; a partial run has no score — cost if wrong: the shorter reports ship with sample checks only, and the README and Accuracy page say so.

## Small problems left for later

- feedback that is only a bare figure hides that figure from the check on the new version, so the update is refused although the papers have it
- a change whose job fails after the file moved on stays "waiting" in its table; nobody sees it
