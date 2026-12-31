# Progress

Fast track. Updated Thursday 31 December 2026.

## Phase 0: Foundations

**The gate has passed.** Live at <https://web-production-c86bc646.up.railway.app> since 29 December 2026. On the live site, `/api/health` shows the database and worker as `ok`, a test job made the round trip through the worker, and the component gallery isn't there.

CI runs the checks on pull requests and on `main`. The same checks also run on a computer before each upload. See `docs/decisions/0003-deploy-from-computer.md`.

| Test in the plan | Where |
| --- | --- |
| Refuses to start without a needed variable, and names it | `tests/e2e/foundations.spec.ts` (web), `tests/integration/system.test.ts` (worker) |
| `env:check` never prints a value, and git ignores both files | `tests/integration/system.test.ts` |
| `/api/health` reports the database and worker separately | Both files above |
| A job added by the web app is completed by the worker | `tests/e2e/foundations.spec.ts` |
| Every component passes axe | `tests/e2e/foundations.spec.ts` |

### Decisions to check
- A stopped worker shows on `/api/health` but doesn't fail it, so it can't make Railway roll back the web app.
- `POST /api/system-check` was public in Phase 0. From Phase 2 it needs a role that may see results.
- The component gallery exists only in the browser-test build, never in production.
- TypeScript is 6.0 and ESLint 9, because the lint tools don't support newer versions yet.

## Phase 1: Tarnfield's world

**The tests pass.** One part of the gate is yours: open six files in `data/generated` and check they look like papers a broker would send. Good ones to open are Delmar, Orrin and Benning in `demo`, any two in `practice`, and one in `final`, which uses a layout the agents never see in training.

There are 46 submissions, 40 past decisions, the appetite guide, and the broker and sanctions lists. Every expected answer was written by hand first, then compared with the rules.

| Test in the plan | Where |
| --- | --- |
| Every rule passes, fails, handles missing data and is right exactly on its limit | `tests/unit/rules.test.ts` |
| Demo cases give the expected result, and each case fails only its own rules | `tests/unit/cases.test.ts` |
| Delmar's locations and total | `tests/unit/cases.test.ts` |
| The number of each type in each set | `tests/unit/cases.test.ts` |
| Generating twice gives the same files | `tests/unit/generated-files.test.ts` |
| Every file opens with selectable text, and each fact is where the answer key says | `tests/unit/generated-files.test.ts` |
| No final test case appears in the app, prompts, examples or practice files | `tests/unit/generated-files.test.ts` |

### Decisions to check
- **The mix for 16 files.** The plan gives a mix for 24. For 16 it is clean 2, missing 3, contradictory 3, outside appetite 2, above authority 2, judgment 2, duplicate 1, hostile 1.
- **"Today" for the rules is the day the broker wrote the email**, so a file doesn't change group because time passed.
- **A file outside appetite isn't held up by missing details.** It goes straight to Likely decline.
- **Claims history older than 90 days counts as a question for the broker**, not only as a failed rule.
- Broker addresses end in `example.com`, which can never be real.

## Phase 2: Backend core

**The gate has passed, and it is live** (version `e9462f7`). All tests pass. On the live site, each of the six roles was signed in and sees what it should, requests without a sign-in are refused, and a job made the round trip through the worker.

| Area | Where |
| --- | --- |
| Statuses, working days, permissions and views | `tests/unit/{statuses,working-time,permissions}.test.ts` |
| Every role against every action, in every API route, and workspaces kept apart | `tests/integration/permissions.test.ts` |
| Emails, facts, decisions, two people at once, double clicks, compliance holds, policy system | `tests/integration/files.test.ts` |
| Leavers, handovers, limits, and rule changes that need a second person | `tests/integration/people-and-rules.test.ts` |
| A record that can't be edited, deleted or emptied | `tests/integration/records.test.ts` |
| Sign-in, limits, expiry and starting again | `tests/integration/sign-in.test.ts` |
| Each role's view, in a real browser | `tests/e2e/sign-in.spec.ts` |

### Found by the browser tests
In the built app, every API address without an ID in it (such as `/api/submissions`) returned an error, because Next.js passes such routes no `params`. The integration tests missed it: their helper always passed an object. The helper now does what the built app does, and 15 tests fail without the fix.

### Decisions to check
- **Who sends the decision email:** the person who decided, or whoever holds that step now. After a referral that is the senior, not the underwriter who referred it.
- **During a compliance hold, everyone except the compliance lead sees only the status**, and no email can be sent.
- **One person per role in the demo.** So reassigning a file, or making someone inactive, can only show an explained refusal there. The tests cover the real thing with more people.
- New submissions stay "Received" until the Reader exists in Phase 3.

## Phase 3: One submission, end to end

**The gate has passed, and it is live** (version `1c7ad4e`, tagged `slice-1`). On the live site, with real model calls, Delmar went from the broker's email to a decision email, with every step in the record. A practice submission that Ledger had never seen went from an upload to a decision too. Before that, the real model read all eight demo files correctly on a computer.

| Test in the plan | Where |
| --- | --- |
| A fact with the wrong line, no line or an invented value is rejected | `tests/unit/reader.test.ts`, `tests/integration/reading.test.ts` |
| "$7,200,000", "7.2m" and "7,200,000.00" are the same amount, and "in thousands" gives the right total | `tests/unit/reader.test.ts` |
| No claimant's name in any request to the model, for all 46 submissions | `tests/unit/reader.test.ts` |
| Password-protected, damaged, scanned and disguised files, and the parser's separate process | `tests/unit/parser.test.ts`, `tests/integration/reading.test.ts` |
| The broker confirms a total, and the file moves on | `tests/integration/reading.test.ts` |
| With the agents off, a file goes from email to decision by hand | `tests/integration/reading.test.ts` |
| Same email twice, replies by thread and by reference, general questions | `tests/integration/files.test.ts`, `tests/integration/reading.test.ts` |
| New documents after sending clear the acknowledgements | `tests/integration/files.test.ts` |
| "We have everything" isn't a first response | `tests/integration/people-and-rules.test.ts` |
| The deployed site, with real agents (`npm run test:live`) | `tests/live/upload.spec.ts`, `tests/live/delmar.spec.ts` |
| Delmar in a browser, from preparation to the decision email | `tests/e2e/delmar.spec.ts` |

### Found by the tests
- Closing the panel that shows a source crashed the page in newer versions of Chrome.
- A fact the Reader corrected on its second try was still listed as left out.

### Decisions to check
- The browser tests use the model's recorded replies, and a stand-in for the broker's answer. They never spend money.
- Claimants are recognised by their labels. If a broker sends no claims history, nothing says who a claimant is, so an owner who is also one keeps their name.
- An upload needs at least one file and a sender address ending in `example.com`.

## Phase 4: The agents

**The tests pass.** All eight sample files reached the expected group with real model calls. Real calls for this phase cost about $2.40, under the $3 limit.

| Test in the plan | Where |
| --- | --- |
| A tool that isn't the agent's is refused and logged, and no tool can decide or pass on a file | `tests/unit/agents.test.ts` |
| The 13th tool call is stopped | `tests/unit/agents.test.ts` |
| Unknown sources, and reasons resting only on a past case, are rejected | `tests/unit/agents.test.ts` |
| Hidden instructions change nothing, and appear as a concern | `tests/unit/agents.test.ts` |
| A rate limit is retried, an invalid request isn't | `tests/unit/agents.test.ts` |
| Different owner names send the models exactly the same request | `tests/unit/agents.test.ts` |
| An email waits for a person | `tests/integration/analysis.test.ts` |
| A disagreement is saved and shown. Without the Checker, the file carries on and says so | `tests/integration/analysis.test.ts`, `tests/e2e/delmar.spec.ts` |
| Five files, three runs each, same answer | `scripts/check-consistency.ts`, results in `docs/decisions/0004-a-second-agent.md` |
| Serious concerns must be read before deciding | `tests/e2e/delmar.spec.ts` |

### Found by the tests
- A file prepared by hand that was already complete got stuck. It now carries on.
- A claimant's name typed into a decision reason would have reached the agents later through past cases. Claimants' names are now hidden when the past case is saved.
- On the live site, Delmar took minutes after the broker's reply. Only the first round of each sample had been recorded, and the reply's date would have stopped a recording from matching the next day. The three replies are now recorded too, and match on any day.
- The record showed a decline as "Decided to quote". It now says "Declined it".

### Decisions to check
- **The fairness test compares requests, not answers.** Names are hidden before anything is sent, so the model can't tell the files apart.
- **None of the real sample answers has a serious concern**, so the browser test uses a stand-in answer to check that one blocks the decision.
- **The Checker's value isn't measured yet.** Phase 6 does that.

### On the live site
Delmar passed on version `bb3647e`, from the broker's email to a recorded decision. The upload check passed with Phase 5.

## Phase 5: The screens

**Every role has its own screens and menu.** Live email (5A) is one of the fast track's cuts.

| Test in the plan | Where |
| --- | --- |
| Serious concerns first, a reason always, nothing preselected | `tests/e2e/delmar.spec.ts` |
| A fact opens its document at the right line | `tests/e2e/delmar.spec.ts` |
| Queue order: group, deadline, size | `tests/unit/screens.test.ts` |
| The rule preview matches what publishing does, and a negative limit is refused | `tests/integration/people-and-rules.test.ts`, `tests/e2e/screens.spec.ts` |
| Time to decide is for the team, never one person | `tests/integration/people-and-rules.test.ts` |
| Each role's main work by keyboard alone | `tests/e2e/screens.spec.ts` |
| axe, and no sideways scrolling at 1280px and 390px | `tests/e2e/screens.spec.ts` |
| A 60-character name and $100,000,000 | `tests/e2e/screens.spec.ts` |

### Interface checklist
"Test" means an automated browser check. "Looked" means checked by eye in screenshots at 1280px.

| Screen | axe | No sideways scroll | Keyboard | Words and layout |
| --- | --- | --- | --- | --- |
| Sign in | Test | Test | Test | Looked |
| Submissions (assistant) | Test | Test | Test | Looked |
| Upload | Test | Test | Not tested on its own | Looked |
| Prepare file | Test | Not tested on its own | Test | Looked in Phase 4 |
| Decisions | Test | Test | Test | Looked |
| Decision file | Test | Not tested on its own | Test | Looked |
| Holds, and a file on hold | Test | Empty list only | Not tested on its own | Looked |
| Records, and one record | Test | List only | Test | Looked |
| Rules, and changing one | Test | Test | Test | Looked |
| People | Test | Test | Not tested on its own | Looked |
| Results | Test | Test | Not tested on its own | Looked |

### Found by the tests and by looking
- A wide table made the whole page scroll sideways on a phone. Now only the table scrolls.
- The compliance lead was asked to clear or confirm a sanctions match without being told which name matched. The page now shows both names.
- "None" as a senior underwriter's authority limit read like zero. It now says "No limit", and roles that don't quote say "Can't quote".

### On the live site
Both checks passed on version `0f97a2e` on 29 December: Delmar in 23 seconds and a new upload in 60 seconds.

### Still open
- **Someone who hasn't seen Ledger should decide on Kessler while you stay silent.** That is this phase's gate, and only a person can do it.

## Phase 6: Measuring the agents

**The final test met every target on 30 December.** One thing is left, and only a person can do it: reviewing serious concerns.

| Run | Facts | Groups | Cost at API prices |
| --- | --- | --- | --- |
| Practice round 1, through the Claude API | 13 of 16 submissions finished, nothing wrong in those | 13 of 13 | $1.20 |
| Practice round 2, through GitHub Copilot | 385 of 385 | 16 of 16 | $1.31 |
| Final test with the Checker, through GitHub Copilot | 463 of 463 | 16 of 16 | $1.63 |
| Final test without the Checker, through GitHub Copilot | 463 of 463 | 16 of 16 | $0.76 |

Round 1 was cut off when the computer went to sleep. Round 2 ran all 16 again from the start, so the two routes are never mixed in one score. The agents didn't change between any of these runs.

### Decisions to check
- **Tests go through GitHub Copilot**, as you asked, so the Claude credit is kept for the product. The Accuracy page says which route each run used. `src/evals/copilot.ts` compares every request with the product's own, and a run that differs isn't saved.
- **No round was used to fix mistakes**, because practice didn't show any. So the six worked examples were never shown to the agents.
- **The Checker stays on.** It changed one recommendation in 16, for about 5 cents a file. `docs/decisions/0004-a-second-agent.md` has the details.
- **A run that was cut off can be finished once**, and only for submissions that got no answer. The Accuracy page says when that happened, and the cost of both attempts counts.
- **Serious concerns missed can't be graded by code.** A person has to review them: `npm run eval -- review <run> --by "Name"`.

## Phase 7: Hardening

| Test in the plan | Where |
| --- | --- |
| Every Release 1 scenario has a test | `npm run scenarios`: 56 of 56. Three more moved to "Launch" with live email |
| A restored backup opens, with its audit record intact. Damaged, altered or incomplete ones are refused | `tests/integration/backup.test.ts` |
| Killing the worker restarts the job, with nothing sent or decided twice | `tests/integration/system.test.ts`, `tests/integration/people-and-rules.test.ts` |
| Two visitors never see each other's changes | `tests/integration/permissions.test.ts`, `tests/integration/records.test.ts` |
| With the model blocked, samples open and new runs explain themselves | `tests/integration/reading.test.ts`, `tests/integration/analysis.test.ts` |
| A fresh clone runs from the README alone | Done by hand on 30 December: all eight samples were prepared |
| Every page only runs its own scripts, and every answer has security headers | `tests/e2e/foundations.spec.ts` |

### Found by the review
- **Serious: a page had no limit on which scripts it could run.** Now only our own scripts run, even if text from a document tried to add one.
- **Serious: a database error could put a broker's text in the logs.** Only the kind of error is logged now.
- **Serious: a file could wait 15 minutes after a worker crash.** Now about two.
- **`npm run dev` didn't start on a fresh clone.** The tests and the live site use a different command, so only following the README showed it.
- The sign-in and spreadsheet libraries had known security problems. Both are updated.

- After the update, the sign-in library logged a harmless error at every sign-out. That's fixed.
- The Accuracy page showed four missed targets without saying they all came from the three submissions that got no answer. It now says so. The scoring hasn't changed.
- After a first sign-in, the list stayed on an empty "Preparing" tab, so the product looked empty. It now moves to the files that need something, unless the visitor picked a tab.

### On the live site
Version `5dd2510` went live on 30 December, and Delmar passed in 21 seconds. Every page of every role opened with no errors, in Chrome and in Safari's engine, each in a clean window.

### Decisions to check
- **Nightly backups are built but switched off**, because they need a storage bucket on the Railway account. `/api/health` says `"none"` until then. The README has the steps.
- **Two unused tables stay in the database** (`eval_runs`, `eval_results`). Dropping them would stop the previous release from being put back.
- **Nothing is deleted automatically**, including demo workspaces.

Dana's answers are not in yet, so the plan's written assumptions apply.

## After the review: what a visitor notices first

Not on the live site yet. It needs `npm run deploy`.

| Change | Test |
| --- | --- |
| The sign-in page says to start as Maya, and empty lists say how to fill them | `tests/e2e/sign-in.spec.ts` |
| Delmar's owner says why the name is hidden, instead of "Claimant 1" | `tests/unit/screens.test.ts`, `tests/e2e/delmar.spec.ts` |
| Deadlines and response times count from when a file reached us, not the date on the sample email | `tests/integration/files.test.ts` |
| The Holds page says how to see a real hold, using an invented name on the list | `tests/e2e/screens.spec.ts` |
| The record and its export show what the AI recommended and why, and the conditions of a quote | `tests/integration/analysis.test.ts`, `tests/unit/screens.test.ts` |
| A senior underwriter is told the referral is done, and their decision isn't counted as disagreeing with it | `tests/integration/analysis.test.ts`, `tests/unit/screens.test.ts` |
| "People needed" leaves out a measured time under five minutes | `tests/unit/screens.test.ts` |

### Decisions to check
- **Five minutes is our choice.** The plan says to use the measured time. Below five minutes it only shows how fast someone clicked through samples, so the page says why it's left out.
- **Delmar and Kessler keep their January 2027 dates**, because the broker's email states them and every fact shown has to match its source.
- **Files prepared before this change** don't have the AI's recommendation in their record.
- **The demo stays at eight samples**, as the plan says. So no sample shows a serious concern or an open disagreement between the agents. The README lists this as a known limit.

## Demo submissions rebuilt as full broker papers

**Recorded twice.** The first answers cost $1.99. They were replaced later on 31 December 2026, when the report became the product (see below).

| Change | Test |
| --- | --- |
| Applications describe the work, answer risk questions, list five years of premiums and describe each building | `tests/unit/broker-papers.test.ts` |
| Loss runs show every policy term, and what was paid, spent and reserved on each claim | `tests/unit/broker-papers.test.ts` |
| Schedules have notes above the headings, construction codes, roof years and totals | `tests/unit/broker-papers.test.ts` |
| A claimant is named only when somebody outside the business claimed | `tests/unit/broker-papers.test.ts` |
| Read correctly, the papers pass every check and give exactly the facts in the answer key | `tests/unit/broker-papers.test.ts` |
| Recording compares each real answer with the answer key and stops at $6 | `tests/unit/broker-papers.test.ts` covers the comparison |

### Decisions to check
- **The practice, example and final test papers haven't changed**, byte for byte. The published scores describe them.
- **No new facts or rules.** Roof type, protection class, alarms and premiums are printed, but the product doesn't read them yet. That would change the agents' instructions, so it would need new test rounds.
- **Delmar's owner is no longer hidden.** The name was only hidden because the old papers called the owner a claimant. Lakefront and Orrin now show hidden claimants.
- **Floor areas are smaller**, so building values are believable for 2026. Totals are the same, except Benning's annual sales, which were too high for 448 rooms.
- **Each building shows one renovation year.** Real papers may give several, and the agents haven't been tested on that.
- **Addresses are in one column.** Real schedules often split the street, city and ZIP, which the product can't join yet.

## The underwriter's side, and every hand-off

Not on the live site yet.

| Change | Test |
| --- | --- |
| Decisions opens with what is waiting, its total value, the next reply due and the brokers still to tell | `tests/unit/screens.test.ts`, `tests/e2e/handoffs.spec.ts` |
| Each file shows what stands out, what the agents recommend and whether it's new | `tests/integration/files.test.ts`, `tests/e2e/handoffs.spec.ts` |
| The assistant and the underwriter have their own ways in, at `/assistant` and `/underwriter` | `tests/e2e/handoffs.spec.ts` |
| S31: an underwriter's question reaches the assistant with an email to the broker already written, and the answer comes back beside the question | `tests/unit/handover.test.ts`, `tests/integration/files.test.ts`, `tests/e2e/handoffs.spec.ts` |
| The senior underwriter sees who referred a file and why | `tests/unit/handover.test.ts` |
| S39: a broker's message after a decision is marked in the list and shown on the file | `tests/unit/handover.test.ts`, `tests/integration/files.test.ts` |
| The assistant sees what was decided, except on a referred file, where the plan shows only its status | `tests/integration/files.test.ts` |
| In the demo, an empty Decisions page can send the finished samples, and a file page offers to carry on as whoever has it now | `tests/e2e/handoffs.spec.ts` |

### Decisions to check
- **Quote, decline and refer are on the file, not in the list.** The plan puts the decision beside the evidence, and serious concerns must be acknowledged first.
- **"Send Maya's finished samples" is a shortcut for a visitor's own clicks.** It signs in as the assistant, uses the normal send action, and signs back in. The server gives it no extra permission, and the record shows Maya sent them.
- **Only the two strongest reasons show at first** under "Agent recommends", so the decision is close to the top. The rest are one click away.

## The report becomes the product

**Built. The final accuracy test hasn't been taken.** The design was approved on 31 December 2026. Real model use cost $11.19 in total, out of the $13.10 that was allowed.

| Change | Test |
| --- | --- |
| About 30 new facts, long facts copied from several lines, and answer keys for them | `tests/unit/{facts,reader,broker-papers,cases}.test.ts` |
| Claims to premium, worst-case loss, yearly figures, roof age and value per square foot, worked out in code | `tests/unit/report-figures.test.ts` |
| Something essential missing holds the report. Something smaller marks it "Incomplete report". One email asks for everything | `tests/unit/{missing-details,question-email}.test.ts`, `tests/e2e/assistant.spec.ts` |
| Strengths, a condition, and claims and disaster sentences, within strict limits. Never a premium | `tests/unit/agents.test.ts` |
| The assistant asks for a change, and sees what was changed or kept | `tests/unit/agents.test.ts`, `tests/integration/feedback.test.ts`, `tests/e2e/assistant.spec.ts` |
| Questions about a report, answered only from its papers | `tests/unit/agents.test.ts`, `tests/integration/questions.test.ts`, `tests/e2e/{report,assistant}.spec.ts` |
| The report as a dashboard, with the decision in view at 1280 × 800 and a source behind every row | `tests/unit/{report,evidence}.test.ts`, `tests/e2e/report.spec.ts` |
| A Home for the assistant and one for the underwriter, one Reports page, and a side menu | `tests/unit/screens.test.ts`, `tests/e2e/{assistant,handoffs,sign-in}.spec.ts` |
| Tests of the writing, ten requests for a change and fifteen questions | `tests/unit/evals.test.ts`, `tests/integration/evals.test.ts` |

### Found by the tests
- Kessler's first real report had 375 words. The agent's word limits are tighter now, and the page no longer says the same thing twice.
- Six browser and database tests depended on stand-in answers, on timing or on files left by earlier tests. Their setup is fixed, and two expect what the real answers say.
- An underwriter's question to the broker was hidden behind the draft about smaller details. One email now asks both.
- When a model's reply was cut off or refused, our client library reported a broken format instead of the real reason. The right reason now shows.
- Changing person in the moment a report was loading again sent the visitor Home instead of keeping the report open. Fixed, with a test that forces it.
- The final review found two gaps, both fixed with a test that failed first. Feedback could make a serious concern look less serious, so the underwriter could quote without reading it. And a restored backup left a report that was being changed locked for good.

### Still open
- **The final test hasn't been taken, and practice hasn't been run again since the last changes.** Practice round 3 found two causes behind its 12 mistakes: a claim's cause repeated as its description, and "X Company" not matching "X Company LLC". Both are fixed in code, with tests. Then the reports were made shorter. A new practice round, the final test and the rest of the quality tests cost about $9 to $10.
- **Six requests for a change and fifteen questions weren't tried**, because the quality test reached its limit.
- **Two small problems.** Feedback that is only a bare number is refused, even when the papers have that number. And a requested change that fails after its report has moved on stays "waiting" in the database, where nobody sees it.
- Kessler's report has 297 words for the underwriter, within the limit of 300. The assistant's view has 315, because it also has the box for asking for a change.

### On the live site

Version `84ca197` went live on 31 December 2026. Every check passed first: 1,351 unit and database tests, 49 browser tests, 56 of 56 scenarios and the search for secrets.

- Delmar went from an email to a decision in 22 seconds, on saved answers. All eight samples were ready 18 seconds after the first sign-in.
- One uploaded submission was read by the real agents, corrected, sent on and quoted, in 1.4 minutes.
- On Kessler, the assistant asked for a change (28 seconds) and asked a question (6 seconds). The underwriter then recorded a quote.
- The first upload check stopped, because its sample papers are from October and their claims history had just passed 90 days. Ledger was right to hold the report. The check now corrects both old dates first.
- The first deploy stopped at a browser test. Another test had emptied the queue they share. That cleanup is gone, and the browser tests now have two workers.

### Decisions to check
- **A question skips the limit on live runs**, but not the spending limit, and has its own 20 a day.
- **Each person sees their own questions on the report.** Everyone's are in History.
- **The other four roles keep their pages** and get only the new menu and colors.
- The design lets the owner grade five reports to compare with the model grader. That comparison isn't built.

## Clearer screens for the assistant and the underwriter

| Change | Test |
| --- | --- |
| The received date and how long ago it was, in place of the reply due date. The longest open comes first | `tests/unit/{pace,screens}.test.ts`, `tests/e2e/report.spec.ts` |
| The usual time to reply on Home, and the time each finished case took | `tests/unit/pace.test.ts`, `tests/e2e/report.spec.ts` |
| Home, Cases, Approvals, Reports and Settings in the menu, with a count beside Approvals | `tests/unit/{approvals,screens}.test.ts`, `tests/e2e/{assistant,handoffs}.spec.ts` |
| Quote, Refer and Decline at the top of the report in soft colors. One click decides, and a note is optional | `tests/e2e/{report,delmar,screens}.spec.ts` |
| The record says by itself whether the person agreed with the agent or went against it | `tests/unit/screens.test.ts`, `tests/integration/analysis.test.ts` |
| The underwriter's panel shows only the advice, any serious concern to read first, and two ways to ask | `tests/e2e/{report,delmar}.spec.ts` |

### Decisions to check
- **Settings is a placeholder**, as asked. The page says so.
- **One click decides, but sends nothing.** The broker's email still needs "Send email", and "Reopen this decision" undoes a wrong click before that.
- **A quote carries the condition the agent recommends** unless the person changes it. It shows in the panel and in the email before it goes.
- **A serious concern still has to be acknowledged** before a quote or a decline.
- **A case moves from Cases to Reports once the broker knows the decision**, or once it's closed.
- **The received date is when the email reached us.** The sample emails were written earlier, so History shows older dates on them.
- Deadline and urgency are still worked out and stored. No screen shows them now.
