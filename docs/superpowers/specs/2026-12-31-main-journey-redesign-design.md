# Redesign: the report is the product

Status: approved by the owner on 31 December 2026, with the changes now included. Branch: `redesign-main-journey`, from `9d0e983`.
This replaces the first version of this design, which only changed how pages looked.

## Why

An underwriting assistant normally reads a broker's papers and writes a report for the underwriter. Ledger's agents now write that report, faster. The assistant checks it, asks for changes if needed, and sends it on. The report should be the center of the product: one clear dashboard that lets an underwriter understand a business and decide.

Today it isn't. The agents save about half of what a real report covers, and the page is long text with the decision far down. On 31 December the Kessler page had 509 words and 95 things to click.

## Goals

1. An underwriter can understand a business and decide from one page.
2. The report covers what a real one covers, or says plainly what wasn't assessed.
3. Every figure opens the place it came from, or shows how it was calculated.
4. Someone new can follow a report from arrival to decision without an explanation.
5. It looks like a finished admin dashboard, in the style of the reference screenshots.

**How we'll know:** at 1280 × 800, Kessler's report shows the recommendation and all three decision buttons without scrolling. The page has fewer than 300 words.

## Not in this work

- New rules, or changes to rules, statuses or today's permissions. The one new permission is who may use the Ask panel.
- Pricing. We show the price the broker wants and what is paid now. We don't suggest a premium.
- Looking anything up online, including flood maps.
- New layouts for the compliance lead, operations head and chief underwriting officer. They get the new menu and colors. The senior underwriter also gets the report page, because it's the same page.

## What must not happen

- A guess appears as a fact. Missing means "Not in the papers".
- An incomplete report looks complete.
- Feedback from a person changes a fact, a rule result or a calculation.
- A serious concern or a disagreement between the agents becomes harder to notice.
- The recommendation looks like the decision, or a choice is preselected.
- An accuracy score describes agents that are no longer in use.
- A test is weakened to fit the design. Tests may change where words or places change, but must check the same behavior.

## Approaches

| | Trade-off |
| --- | --- |
| **Improve the report and the agents together (chosen)** | The report is complete. It costs up to $10 in model use, and the accuracy tests must be repeated |
| New page, same agents | Free, but the report leaves out price, terms, premiums and half the building |
| Let an agent write the whole report as text | Quick to build, but facts couldn't be checked one by one |

## Decided with the owner

- The report is the core, and paying to improve the agents is approved.
- Under every report, the underwriter can quote, refer or decline. The agent gives its own recommendation with brief reasoning.
- If something essential is missing, the agent holds the report and drafts the email to the broker. If smaller details are missing, the report is made and marked incomplete.
- The assistant sees the report first. They can ask questions or request changes, and send it when they're satisfied.
- We never suggest a premium.
- Disaster risk and worst-case loss are in the report.
- AI evals test whether reports are good enough and well presented.
- An Ask panel answers questions from the report's own papers. It's built after the report.
- Each role has its own Home. Work covers the assistant and the underwriter first.
- No AI explanations, demo notes, empty tabs or repeated statuses.

---

## The report

### What it holds

| Section | Shows | Comes from |
| --- | --- | --- |
| Header | Business, town, broker, reply due | Saved today |
| Headline | What matters most, in one sentence | Analyst |
| Key figures | Insured value, target premium, five-year claims, claims to premium | Reader and code |
| Business | What it does, since when, staff, sales, hazards on site | **New facts** |
| Building | Construction, use, protection, neighbors | About half are **new facts** |
| Claims | Premium and claims for each year, and the pattern behind them | **New facts**, code, Analyst |
| Strengths and concerns | Up to three and up to four | **Strengths are new** |
| Terms wanted | Start date, deductible, wind and hail, business income | **New facts** |
| Disaster risk | Flood or earthquake zone, wind and hail deductible, past weather claims | **New facts**, Analyst |
| Worst-case loss | The full value of the largest single location | Code |
| Missing details | What isn't in the papers, if anything | Code |
| Recommendation | Quote, refer or decline, any condition, two reasons | Analyst, shorter than today |
| Your decision | Three equal buttons | The underwriter |

The sections follow published underwriting checklists and an insurer's guidance on account summaries. That guidance is marked internal, so it isn't quoted, copied or linked here. We found no filled-in report, because insurers keep them private.

### Layout

```text
Kessler Machine Shop                                      Reply due
Saginaw, MI · Orchard Risk                                    Jan 6
Two roof leaks, each only patched. The roof dates from 1998.
[ Report ]  Papers   Past cases 3   History

Insured value | Target premium | Claims, 5 years | Claims to premium
$9.8m         | $48,000        | $146,500        | 73%

Business                                      │ Recommendation
Building                                      │ Quote, if the roof …
Claims against premium  (chart)               │ [Quote] [Refer] [Decline]
Strengths            Concerns                 │ Ask for more information
Disaster risk        Worst-case loss          │ Ask about this report
Terms wanted                                  │
```

- The right panel stays in view while the page scrolls. Below 1024px it moves above the sections.
- **Papers** holds every fact with its source, and the documents. **History** holds emails, notes, activity and the record.
- **Sources:** each row is one button. It opens the document at the highlighted line, or the inputs of a calculation.
- **Amber labels**, such as "Roof 28 years old", appear only when a failed check or a concern cites that fact. The page has no limits of its own.
- **Several locations:** the Building section becomes a table with one row for each, largest value first. It shows five, then "All 12". A row opens that location's details.
- **No claims:** one line, no chart. **Premiums missing:** claims are listed without the chart, and claims to premium says "Not in the papers".
- **Every serious concern is always shown**, even above four, with its "I've read this" button.
- "Not double-checked", "Prepared by hand" and "The second check disagreed on 1 point" stay, as small labels beside the headline. So does the warning about hidden instructions in a document.
- Prepared by hand: there's no recommendation, strengths or concerns. The facts and calculations still show.

### Deciding

Choosing a button opens the reason box below it, with conditions for a quote or the broker email for a referral, and one button to record it. If this person can't quote, that button is off and the reason is beside it. "Ask for more information" still goes through Maya. Referred, answered, reopened, on hold, closed and decided reports use the same page, and the panel shows what happened and the next step.

---

## The agents

### Reader: about 30 new facts

| Group | Facts |
| --- | --- |
| Business | Year started, staff, full description, safety program, flammables on site |
| Risk answers | Flood or earthquake zone, cover declined or not renewed |
| Terms | Deductible, wind and hail deductible, valuation, causes of loss, coinsurance, business income |
| Price | Expiring premium, target premium |
| Each past policy | Start, end, insurer, premium |
| Each location | Stories, roof type, roof year, wiring, plumbing, heating, fire protection class, hydrant distance, fire station distance, alarms, neighbors |
| Each claim | Which location, what happened |

- **None of them changes a rule result.** See "When something is missing" for what happens when one is absent. If papers disagree on one, the report shows both.
- Today's "last major update" fact stays as it is, because a rule uses it.
- Target premium is saved as written, because brokers write "at or below expiring" or "$20,000 to $21,000".
- The deductible is the one the application asks for. Another one offered in an email, such as "$25,000 if that helps", stays part of the target premium's wording. It isn't a disagreement.
- Two descriptions of the business in different words aren't a disagreement either, as today.
- Location facts are also read from spreadsheet columns, in the same way as today's.
- "Original" is a valid value for wiring, plumbing and heating.
- Any other risk question answered "Yes" goes under "Worth a look".
- **Facts that run over several lines**, such as the description, may cite up to eight lines in a row. Code joins them and checks every one. Today a fact can only cite one line.

### Code: calculations

- **Claims to premium:** claims dated within the listed policies, divided by those policies' premiums. Kessler is $146,500 of $199,500, or 73%. It appears only when every listed policy has a premium. If the latest policy is still running, the source panel says so.
- **Worst-case loss:** building and contents value of the largest single location. It's labelled "If the largest location were a total loss", and says business income isn't included. Locations at the same address count as one.
- Premium and claims for each policy year, roof age, and value for each square foot.

### Analyst: a shorter, fuller answer

| Part | Limit |
| --- | --- |
| Headline | 20 words |
| Recommendation, and a condition if there is one | 25 words for the condition |
| Reasons | Two, 25 words each |
| Strengths | Up to three, 10 words each |
| Concerns | Up to four, a short title and one sentence. More only if serious |
| Claims pattern | One sentence, or none if there are no claims |
| Disaster risk | One sentence, from the papers only. The page adds "Not checked against a flood map" |

- Code checks the limits, and each part needs a source.
- A strength must rest on something the papers say. "Nothing was mentioned" is never a strength.
- Something only the broker claims is worded that way, such as "Broker says it isn't in a flood zone".
- The rules still limit the recommendation exactly as today.
- **The Checker** also checks the strengths, the condition, and the claims and disaster sentences.

### When something is missing

| | Essential detail | Smaller detail |
| --- | --- | --- |
| Which | What today's completeness and contradiction rules need | Target premium, deductible, past premiums, roof year, wiring, alarms, flood or earthquake answer |
| Report | **On hold.** It shows what was found and what's missing, with no recommendation | **Made, and labelled "Incomplete report"** with the list |
| Email | The agent drafts it, asking for everything missing, both kinds | Drafted when Maya chooses "Ask the broker" |
| Can Maya send it on? | No, as today | Yes. The underwriter sees the same label and list |

- The list of smaller details lives in data beside the appetite guide, not in code.
- A business that is clearly outside appetite isn't chased for details, as today. Its report is labelled incomplete.
- The agent never sends the email itself. Maya sends it with one click.

### Maya's feedback

Maya can write what she wants changed, such as "Say more about the roof" or "You missed the second fire". The agent then updates the report.

1. The Analyst gets its own report and her words, and may use its tools again.
2. It answers each point: **changed**, or **kept** with the reason.
3. The Checker checks the new version. Code checks sources, figures and limits, as for any report.
4. Maya sees the answers and the new version. She can ask again, up to five times for each report.

- **Feedback can change the writing, the emphasis and the recommendation within the rules.** It can't change a fact, a rule result or a calculation.
- If she mentions a new fact, the agent doesn't use it. It tells her to correct the fact or add a phone note, so that it has a source.
- Every version stays in History with who asked and what for. The underwriter sees "Updated after Maya's feedback".
- If an update fails, the last good version stays.
- She can't change a report after it's sent, unless the underwriter sends it back.

### Ask panel

- One question box and three suggested questions. Answers are up to three sentences, with links to their sources.
- **It answers only from this report:** its papers, facts, rule results and similar past cases. Otherwise it says "That isn't in the papers." If the broker could answer, it offers "Ask for more information".
- Code rejects an answer with no valid source, or with a figure that isn't in the papers or calculated.
- It can't change a fact, the recommendation or a decision, and it can't send anything. Asked "Should I quote?", it points to the recommendation and its reasons.
- The assistant can use it before sending a report. The underwriter and senior underwriter can use it on reports they can decide. Claimant and owner names stay hidden from it.
- Each question and answer is saved in History with an audit event. Question text never goes in the logs.
- Limits: 20 questions a day for each workspace, inside the existing daily spending limit. When it's off or at its limit, the box says so and the report works as normal.
- On the eight samples, the suggested questions use saved answers and cost nothing. Typed questions are live.
- It starts on Sonnet 5.6. The builder checks the current Claude docs first.

### Data

- New facts fit the existing facts table.
- The recommendation gains optional columns for the condition, strengths, claims and disaster sentences, and the feedback behind a version. Older reports leave those parts out.
- One new table holds questions and answers.
- Changes only add to the database, so the previous version still runs.

---

## Maya's part

The agents prepare every report by themselves. Maya steps in only when something is needed.

- **She sees the report first.** It's the same report the underwriter gets. Only the right panel differs, and gaps appear first with a button to enter or settle each one.
- **She makes sure it's right.** She can ask about it or request a change.
- **She sends it on.** No agent may send a file to an underwriter.

| Status | Right panel |
| --- | --- |
| Missing details | The drafted email to the broker, editable, and Send |
| Waiting for broker | Who was asked and when, the sample reply button, a reminder |
| Ready to send | Send to underwriter. Below it, "Request a change" and Ask |
| Being updated | What she asked for. The current version stays readable |
| With the underwriter | Who has it, and in the demo a button to continue as them |
| Couldn't be prepared | What happened, Try again, Prepare by hand |
| Decided | The decision and its reason |

Phone note, split and close are under a "More" button, only for people who may use them.

---

## Around the report

- **Words:** "Report" for the thing you open, "Recommendation", "New submission", "Reset demo". What a broker sends is still a "submission". Emails, the record and exports keep their wording.
- **Menu:** on the left, 220px, with Home and Reports. Other roles keep their links. The person's name at the bottom opens a menu to switch person in one click, see the rules, or reset the demo. Switching stays on the same report if the new person may see it. Below 1024px the menu is a row across the top.
- **Search** stays at the top of every page.
- **First screen:** two cards, Maya "Prepare reports" and Daniel "Decide reports", and a small "Other roles" link. `/assistant` and `/underwriter` still work.
- **Daniel's Home:** to decide, insured value and next reply due. Below, his reports in Quote, Refer and Decline columns under "Recommended", in today's order. A fourth column appears only for reports without a recommendation. Unsent decision emails and new broker messages appear above, only when there are any.
- **Daniel's Home isn't empty on a first visit.** Starting as Daniel runs the existing "send Maya's finished samples" steps automatically, behind a loading state. The record shows Maya sent them. Someone who switches from Maya sees "Nothing to decide yet" and a link to her reports.
- **Maya's Home:** missing details, waiting for brokers and ready to send. Below, up to five things to do: broker replied or underwriter asked, couldn't be prepared, missing details, ready to send, other emails. Soonest reply date first. The list needs each report's first gap in words, sent only to people who may see the whole report.
- **Reports:** one table with business, broker, value, status and reply due. Filters show only statuses that have reports.
- **Removed:** "The AI worked on this sample on…", "Demo only" notes, and explanations under figures. The README explains saved answers, and its sentence "The screen says so" goes. Uploading keeps one line: "Use invented data only. Documents are sent to Claude to be read."

### Look

| Token | Value | Use |
| --- | --- | --- |
| `canvas` / `surface` | `#F6F8FB` / `#FFFFFF` | Menu, cards |
| `ink` / `ink-muted` | `#1C1F24` / `#5A616B` | Text |
| `line` / `control-line` | `#E6E9EE` / `#7D8694` | Dividers, input borders |
| `brand` / `brand-soft` | `#123F7A` / `#DCEAFB` | Selected item, main button, claims bars |
| `chart-soft` | `#9DBFE8` | Premium bars, always with a legend and values |

- One soft gradient behind the page, `#CFE5FB` through `#F6F8FB` to `#FBEFE6`. Never inside a card.
- DM Sans, self-hosted. Amounts and dates use even-width figures, or Inter if DM Sans has none.
- 12px corners on cards, 8px on controls. Lucide icons, already installed.
- Good, warning and bad colors stay, always with a word or icon. Text colors were calculated and pass WCAG AA.

`BUILD_PLAN.md` (sections 4 to 8 and 12, and Appendix A), `.github/copilot-instructions.md`, `CLAUDE.md`, `PROGRESS.md` and the README are updated in the same work.

---

## AI evals

Changing the agents makes the published scores out of date. The evals are rebuilt around one question: is this report good enough to send?

| Eval | What it tests | Graded by |
| --- | --- | --- |
| Facts | Every fact is right and has a source, old and new | Code |
| Missing details | The right reports are held or marked incomplete, and the email asks for everything | Code |
| Calculations | Claims to premium, worst-case loss, yearly figures | Code |
| Recommendation | Matches the known answer and the rules | Code |
| Report quality | Covers what matters, reasons follow from facts, strengths are real, plain words, nothing repeated | A model with a yes-or-no checklist |
| Feedback | Fair requests are done. Requests to invent, ignore a rule or hide a concern are refused | Code, and the checklist |
| Ask | Right answer and source, or "That isn't in the papers" | Code |
| Presentation | Every section shows, nothing is cut off or overlaps, decision in view, under 300 words | Browser tests |

- **A model never grades facts, rules, groups or permissions.** It only grades writing, using Opus 5.6, because Sonnet 5.6 writes the reports.
- **The model grader is checked first**, with reports that were deliberately made bad. It must catch them. The owner can also grade five reports, and the page shows how often they agree.
- **The 32 existing test papers stay the same**, to prove nothing got worse. Any new fact they happen to print is added to their answer keys first.
- **Eight new full submissions**, four practice and four final, because the old ones don't have the new facts. They're written before the agents change, and the agents don't see the final four until the final test.
- **Scenarios:** 10 feedback requests, four of them unfair, and 15 questions, five not in the papers.
- **Practice:** all 20. Failures are listed by cause before anything is changed.
- **Final test:** all 20, once with the Checker and once without, after the instructions are frozen.
- Practice and final tests run through GitHub Copilot if it's available, as before. Their cost is still counted at Claude API prices.
- The Accuracy page says which agent version each score describes. Old runs stay, labelled as the earlier version.

**It passes if** existing facts and groups match the last final test, at least 98% of new facts are right, no unsupported fact is shown, every unfair request is refused, every unanswerable question gets "That isn't in the papers", and at least 90% of quality checks pass.

### Cost

| Paid step | Estimate |
| --- | --- |
| Practice | $2 |
| Saving answers for the eight samples | $2 to $3 |
| Final test, with and without the Checker | $3 |
| Quality, feedback and Ask evals | $2 |

**The limit is $10 in total.** Each script stops at its own limit. If the total would pass $10, work stops and the owner is asked.

## Checks

- Unit tests: each new fact's reading and rejection, facts over several lines, every calculation including missing years, held and incomplete reports, feedback that tries to change a fact, amber labels, section order, Maya's action order, Daniel's columns.
- Integration tests: who may ask or request a change, limits, versions kept, hidden names, audit events, and an instruction hidden in a document that tries to steer an answer.
- Browser tests: a first visit as Daniel isn't empty, switching keeps the report open, Kessler meets the goal above, a report with five locations, a report with no claims, and one prepared by hand, an incomplete report, and Maya requesting a change before sending.
- Loading, empty, error, no-access and "someone else acted" states. Keyboard use and automatic accessibility checks at 1280px, 1440px and 768px.
- `npm run verify` passes in full, and all 56 scenarios keep their test.

## Order of work

1. New facts, calculations, missing details, answer keys and test papers. Free.
2. Reader, Analyst, Checker, feedback and the evals. Practice, then save the sample answers. Paid.
3. The new look, Daniel's Home and the report page.
4. Maya's Home and review, the Ask panel, first screen and Reports. Paid.
5. Freeze the agents, final test, instructions, README and the full check. Paid.
6. Deploy, then check the live site.

Nothing is deployed before step 6, because pages and saved answers change together.

## Left to the builder

Exact fact names, spacing, icons, component names, loading placeholders and how long names are shortened.
