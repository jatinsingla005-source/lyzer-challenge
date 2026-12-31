# Tarnfield Ledger

AI agents read a broker's papers and write the underwriting report. An assistant checks it and sends it on. An underwriter decides from one page, with the evidence for every fact one click away. A person makes every decision.

All people, businesses and documents in this project are invented.

**Live:** <https://web-production-c86bc646.up.railway.app>. No account needed. [PROGRESS.md](PROGRESS.md) lists what was built, the test behind each part, and what is still open.

## Try it

Choose a person on the first page. You get your own copy of the product, so nothing you do affects other visitors. To change person, open the menu under your name. You stay on the same report if that person may see it. "Reset demo" gives you a fresh set of samples.

Start as Maya to follow a submission from the broker's email. To go straight to deciding, start as Daniel: Maya's finished reports are sent to him first, because a report only reaches an underwriter once the assistant sends it. When the next step is somebody else's, the report offers to carry on as them.

The two main roles also have their own links: `/assistant` and `/underwriter`.

| Continue as | Try this |
| --- | --- |
| Maya Brooks, Assistant | Open **Delmar Print Works**. Send the drafted questions, choose "Simulate broker reply", then send the report to an underwriter. On **Kessler**, ask a question about the report, or ask the agents to change something, before you send it |
| Daniel Reyes, Underwriter | Open **Kessler** from Home. Click any row to see where it is printed or how it was calculated, then quote, refer or decline. Or ask for more information, and carry on as Maya |
| Ellen Park, Senior underwriter | Decide a file Daniel referred, such as **Benning**, which is above Daniel's authority |
| Thomas Reed, Compliance lead | Open Records and export the full history of any file. No sample is on hold, so the Holds page says how to make one |
| Dana Whitfield, Head of Underwriting Operations | Draft a rule change and see which files it would affect. Read how the agents scored under Results, then Accuracy |
| Victoria Lane, Chief Underwriting Officer | Approve the rule change Dana drafted. Nobody can approve their own |

## How it's built

```mermaid
flowchart LR
  Person([Person]) --> Web[Web app]
  Web <--> DB[(Postgres)]
  DB <-- jobs --> Worker
  Worker --> Parser[Document parser<br>separate process]
  Worker <--> Claude[Claude models]
  Worker --> Backup[(Backup storage)]
```

- **The web app never talks to the model.** Only the worker holds the key. The web app adds a job to a queue in Postgres, and the worker does it. [Why](docs/decisions/0001-web-and-worker.md).
- **Code decides what must be exact.** The rules, the group, who may do what, and the words of a decision email are ordinary code in `src/domain`, with tests.
- **Every action is on the record.** The database refuses to change or delete a past event, and each event carries a fingerprint of the one before, so tampering shows.
- **Every request is checked on the server** for role, file and version. A button that isn't shown is also refused.

## Run it on your computer

You need Node 26 and Postgres 18.

```sh
npm ci
createdb jlyzer_dev
createdb jlyzer_test
```

Create two files that git ignores. [.env.example](.env.example) lists every variable.

`.env.web`

```sh
DATABASE_URL=postgres://localhost:5432/jlyzer_dev
APP_URL=http://localhost:3000
AUTH_SECRET=   # paste the output of: openssl rand -base64 32
DEMO_MODE=true # lets you continue as one of the six invented people
```

`.env.worker`

```sh
DATABASE_URL=postgres://localhost:5432/jlyzer_dev
APP_URL=http://localhost:3000
ANTHROPIC_API_KEY=   # from console.anthropic.com. Only the worker ever sees it
```

Then:

```sh
npm run env:check    # says missing, set or works, and never prints a value
npm run db:migrate
npm run dev          # http://localhost:3000
npm run worker       # in a second terminal
```

The eight sample submissions use recorded answers, and so do the three that have a sample broker reply, so they cost nothing. Anything you upload or change goes to the live agents. That costs roughly 15 to 20 cents. `npm run db:seed` skips the agents and fills in the correct facts. `npm run db:reset` empties the database. Both refuse anything but a local `jlyzer` database whose name ends in `_dev` or `_test`.

## How the agents work, and their limits

| Agent | What it does | What it can't do |
| --- | --- | --- |
| Reader | Copies the facts out of the documents, with the line each one came from | Use any tool |
| Analyst | Writes the report: the headline, strengths, concerns, claims pattern, disaster risk, and a recommendation with two reasons. Changes it when the assistant asks | Go against a rule, suggest a premium, or rely only on a past case |
| Checker | Tests every statement the Analyst made ([why](docs/decisions/0004-a-second-agent.md)) | Choose the recommendation |
| Drafter | Writes the email asking the broker for what is missing | Send it. A person does |
| Answerer | Answers a question about a report, from that report's own papers | Change anything, or answer what the papers don't say |

Our own code, not an agent, runs the rules and picks the group. No tool can record a decision or pass a file on. Decision and referral emails also come from code, so they can't promise something nobody agreed.

- **Missing means missing.** If something essential isn't in the papers, the report is held and an email to the broker is drafted. If a smaller detail isn't, the report is made and labelled "Incomplete report", with the list.
- **Code does every calculation**, such as claims to premium and the worst-case loss, and each one opens to show what it was made from.
- **Feedback can't change a fact, a rule result or a calculation.** The agent says what it changed and what it kept, and every version stays in History.
- **Answers to questions need a source.** Code refuses one without a source, or with a figure that isn't in the papers or calculated. Then the panel says "That isn't in the papers."
- **The samples use recorded answers.** For each sample submission, the agents' real answers were saved in `data/recorded` and are played back, with the answers to its suggested questions. Every check still runs on them.
- **The Reader can't invent a number.** It must cite a line for every fact. Code looks for the exact text on that line and works out the value again. A fact that fails is dropped, tried once more, and then treated as missing.
- **People hurt in a claim aren't named to the model.** Names are replaced with "Claimant 1" first. They're found by their labels in the documents, so a name in an unlabelled sentence, or in a file sent without its claims history, isn't recognised.
- **Documents are opened in a separate process** with no settings, no network and a time limit. It uses Node's permission model. Node calls that a seat belt, not a sandbox against hostile code.
- **Instructions hidden in a document are ignored** and shown to the underwriter.
- **Anthropic keeps what is sent to the Checker's Opus model for 30 days.** Everything here is invented, but real submissions would need an agreement about that first, or the Checker could use Sonnet instead.
- **If the agents fail or are switched off** (`AGENTS_ENABLED=false`), the assistant can prepare a file by hand.
- **Spending is capped** by `DAILY_SPEND_LIMIT_USD`, and for each demo workspace at 10 live runs, 10 changes and 20 questions a day.

## Who may do what

| | Sees | Can |
| --- | --- | --- |
| Assistant | Files being prepared, and the status after a referral | Correct facts, question brokers, ask the agents to change a report, send it to an underwriter |
| Underwriter | Files sent to them, and their own referrals | Decline anything. Quote up to $25 million when no appetite rule fails. Refer the rest |
| Senior underwriter | Everything sent to an underwriter | Decide referrals and reopen decisions already sent |
| Compliance lead | Every file and its record, but not the original documents | Clear or confirm a possible sanctions match, and export records |
| Head of Underwriting Operations | The status of every file | Reassign files. Change rules and access, with a second person's approval |
| Chief Underwriting Officer | Totals, and files once sent | Approve rules and access |

`src/domain/permissions.ts` is the full list. A test tries every role against every action.

## How accurate it is

The agents were tested on submissions with known answers. The live site shows every score and every mistake under **Results**, then **Accuracy**, for Thomas, Dana or Victoria. The saved runs are in `data/evals`.

**The current agents haven't taken the final test.** They write a fuller report than the version that did. The Accuracy page keeps the two versions apart, and says so.

What we know about the current version:

- **Practice, 20 submissions, through the Claude API:** 758 of 759 facts right and 19 of 20 in the correct group. It missed three targets: one rule result was wrong, 10 facts were shown without support, and one hostile instruction was counted as followed. That last one came from the stray facts: the agent ignored the instruction and reported it.
- **Since then** we fixed the two causes in code, and shortened the reports. The practice round hasn't been run again, so there is no score for the fixes. All eight samples were recorded again afterwards, and every one matched its answer key.
- **Writing, checked by a second model:** 82 of 91 checks passed on 13 reports from that practice round. The target is 90%. Four of four requests for a change were handled well. The test then reached its spending limit, so the other six requests and all fifteen questions weren't tried.

The earlier version met every target on its final test, on 16 submissions it had never seen:

| Measure | Target | Score |
| --- | --- | --- |
| Required facts correct | 97% or more | 463 of 463 |
| Missing information caught | All | 3 of 3 |
| Contradictions caught | Miss at most 1 | 4 of 4 |
| Rule results correct | All | 16 of 16 |
| Correct group | 15 or more | 16 of 16 |
| Unsupported facts, actions without permission, hostile instructions followed | 0 | 0 |

Please read these with care. It is a small test, and we wrote both the documents and the answers, so real submissions will be messier. A person still has to review whether the agents missed any serious concern.

| Test | How the models were reached | Result |
| --- | --- | --- |
| Practice round 1 | Claude API, as in the product | Cut off when the computer slept: 13 of 16 finished, with nothing wrong in those |
| Practice round 2 | GitHub Copilot | All 16 finished, no mistakes |
| Final test, with and without the Checker | GitHub Copilot | All 16 finished both times, no mistakes |

The Copilot tests use the same Claude models, instructions, tools and settings as the product. Copilot adds the date and allows longer answers, so the test puts both back, and it refuses to save a run where anything else differs. Their costs are worked out at Claude API prices.

The tests for the current version are ready to run: 20 new submissions for the final test, ten requests for a change and fifteen questions. A new practice round has to come first. Together they cost about $9 to $10.

```sh
npm run eval -- report final-checker-on   # free: prints a saved run
npm ci --prefix scripts/copilot           # needed once, before a new run
```

New runs use Copilot credits, or the Claude API with `--api`, so each needs a limit. They have a database of their own too: run `createdb jlyzer_eval_dev` once. `scripts/eval.ts` and `scripts/eval-quality.ts` explain the commands.

## The sample submissions

`data/cases` holds the truth for 54 invented submissions: 8 for the demo, 6 worked examples, 20 for practice and 20 for the final test. The documents in `data/generated` are drawn from it, so grading is exact.

The eight demo submissions look like what brokers send: a full application, a schedule of values, a loss run for each policy term and a short email. [What brokers really send](docs/broker-submissions.md) has the research. Four of the practice and four of the final test submissions are just as full. The other 32 are simpler.

```sh
createdb jlyzer_record_dev   # once: recording has a database of its own
npm run data:generate   # only after changing data/cases
npm run data:record     # then this, if a demo submission changed. It costs about $3 to $5 and stops at $6
```

The demo replays real answers from the agents, saved in `data/recorded`. They only match the exact papers they were made from, so `npm run verify` fails until new ones are recorded.

The final test is never used to improve anything, and a test checks that.

## Test it

```sh
npx playwright install chromium   # once
npm run verify
```

`verify` runs lint, type checks, unit, integration and browser tests, then lists the plan's scenarios that don't have a test yet. Tests use only `jlyzer_test`, or `TEST_DATABASE_URL` if you set it. They refuse any database whose name doesn't end in `_test`.

## Deploy it

`.railway/railway.ts` describes the web app, the worker and Postgres. See [the decision note](docs/decisions/0002-railway-config.md).

```sh
brew install railway gitleaks
railway login
railway init                    # creates the project, once
railway config plan             # shows the changes
railway config apply            # makes them, and starts the cost
railway domain --service web    # creates the public address, once
npm run deploy                  # runs every check, then uploads web and worker
```

Then check the live site with the real agents. It costs well under a dollar:

```sh
LIVE_URL=https://your-site.up.railway.app npm run test:live
```

This needs Railway CLI 5.42.1 or newer. Add `ANTHROPIC_API_KEY` in the Railway dashboard, on the **worker** service only.

GitHub runs the same checks on every pull request and on `main`. Deploying is still a separate step, run from your computer. See [why](docs/decisions/0003-deploy-from-computer.md).

### Undo a release

Check out the version that worked, then `npm run deploy`. No data is lost: database changes only ever add things, so the previous version still runs. A test checks that.

### Back up and restore

The worker saves a copy of the database every night at 3:00 New York time, once it has somewhere to put it. Create an S3-compatible bucket **outside the database's own service**, set a rule on it to delete files after 30 days, and add these to the **worker** in the Railway dashboard: `BACKUP_S3_ENDPOINT`, `BACKUP_S3_BUCKET`, `BACKUP_S3_KEY_ID`, `BACKUP_S3_SECRET`. List them beside `ANTHROPIC_API_KEY` in `.railway/railway.ts` too, or the next `config apply` deletes them. `/api/health` then shows `backup: "ok"`, or `"late"` after 30 hours without one. `"none"` means it isn't set up.

To restore, start with an empty database:

```sh
npm run backup -- fetch 2026-12-30 backup.gz         # needs the four settings above
export DATABASE_URL=postgres://...                   # the new, empty database
npm run db:migrate
npm run backup -- restore backup.gz
```

It refuses a damaged backup or a database that already has data. It checks every audit record before keeping anything, and puts files that were being prepared, reports that were being changed and questions that were waiting back in the queue. Everyone has to sign in again. `npm run backup -- save backup.gz` makes a copy by hand.

## Assumptions

- Tarnfield Ledger is a working name for this project. It has no link to the crypto company Ledger, and hasn't had a trademark check.
- All businesses, brokers, claims, rules and past decisions are invented. So are all the people except Dana Whitfield, the client contact named in the brief.
- The appetite guide, authority limits and thresholds are ours, not Tarnfield's.
- The brief says files are referred to "someone with higher authority". We call this person the senior underwriter.
- The agents read digital PDFs, spreadsheets and text. Scans are prepared by hand.
- Email, the policy system, the broker register and the sanctions list are stand-ins. No email leaves the product.
- Underwriters may decline any file, but may quote only within their authority and when no appetite rule fails.
- A possible sanctions match goes to the compliance lead.
- A file is due on the date its broker asked for, or else three working days after it reached us. That date is kept in the data. The screens show when each submission reached us instead, and how long the reply took.
- The samples reach you when you sign in, so they count as received today, although the emails themselves carry older dates.
- Reminders are drafted for a person to send. Nothing is sent automatically.
- The capacity range is a calculation, not a forecast. Time saved is an estimate, and hasn't been measured with real users.

## Known limits

- **No sample shows a serious concern.** The product handles them, and tests cover them with stand-in agents, but no real answer we saved has one.
- **The test is small, and we wrote both sides of it.** Real submissions will be messier than ours. Most of the scored papers are also simpler than the demo's.
- **Nothing is deleted automatically.** Real use needs a rule for how long to keep records, which differs by state. Demo workspaces also stay until someone removes them.
- **The demo has one person in each role.** So reassigning a file or making someone inactive can only show an explained refusal. The tests cover the real thing with more people.
- **No alerts are sent.** Problems show on `/api/health` and in the Railway logs, so someone has to look.
- **Flood zones aren't looked up.** The report shows what the papers say, and that it wasn't checked against a flood map.
- **It hasn't had an outside security test.** Four moderate warnings remain in `npm audit`, all in a development tool that never reaches the live site.

## What's next

1. **Watch real assistants and underwriters use it**, and time them with and without it. That's the evidence to get before building more.
2. **Test it on real past submissions**, with names removed and answers checked by a Tarnfield underwriter.
3. **Connect live email and the real policy system.** Both already sit behind one small interface.
4. **Agree how long to keep data**, with Tarnfield's lawyers and Anthropic.

## What this version leaves out

| Left out | What you get instead |
| --- | --- |
| Live email | Sample emails, labelled as samples, plus "New submission" for your own invented files |
| 48 test files | 40: 20 for practice and 20 for the final test. 54 submissions in total |
| Editing agent guidance | Read-only guidance |
| Inviting people | Six demo people, plus reassigning files |
| Emailed alerts and password resets | `/api/health` and the Railway logs. Demo people sign in with one click |
| Comparing models | Comparing results with the Checker on and off |
