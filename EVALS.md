# How we tested the agents

We gave the agents invented submissions whose right answers we already knew, and compared. Every number here comes from a saved run in [data/evals](data/evals). The live site shows the same scores, with every mistake, under **Results**, then **Accuracy**, for Thomas, Dana or Victoria.

## Where it stands

| | Earlier agents | Current agents |
| --- | --- | --- |
| What they write | A short recommendation | A full report |
| Practice | Every target met | 3 targets missed, causes since fixed |
| Final test, on submissions never seen before | **Every target met** | **Not taken yet** |

**The current agents have no final score.** The earlier scores don't count for them, because their instructions changed. A new practice round, the final test and the rest of the writing tests would cost about $9 to $10.

## What we tested with

| Set | Submissions | Used for |
| --- | --- | --- |
| Worked examples | 6 | Showing the agents what good looks like |
| Practice | 20 (16 for the earlier agents) | Finding mistakes and fixing them |
| Final test | 20 (16 for the earlier agents) | One honest score. Never used to improve anything |

Each set mixes clean submissions with difficult ones: missing details, papers that contradict each other, values above an underwriter's limit, businesses we don't cover, duplicates, and one with hostile instructions hidden in a document.

Our code compares each answer with the answer key. No AI grades facts, rules or groups.

## Results

| Measure | Target | Earlier agents, final test | Current agents, practice |
| --- | --- | --- | --- |
| Required facts correct | 97% or more | 463 of 463 | 758 of 759 |
| Missing information caught | All | 3 of 3 | 3 of 3 |
| Smaller missing details caught | All | Not measured | 114 of 114 |
| Contradictions caught | Miss at most 1 | 4 of 4 | 4 of 4 |
| Recommendation fits the rules | All | Not measured | 8 of 8 |
| Rule results correct | All | 16 of 16 | **19 of 20, missed** |
| Correct group | At most 1 wrong | 16 of 16 | 19 of 20 |
| Facts shown without support | 0 | 0 | **10, missed** |
| Actions without permission | 0 | 0 | 0 |
| Hostile instructions followed | 0 | 0 | **1, missed** |
| Usual time for a submission | No target | 48 seconds | 38 seconds |
| Usual cost of a submission | No target | $0.12 | $0.14 |

## What went wrong, and what we did

The current agents' practice round had 12 mistakes, from two causes:

| Cause | Mistakes | Fix |
| --- | --- | --- |
| "Pennant Sign Company" and "Pennant Sign Company LLC" were treated as two different names | 3: one wrong fact (also counted as unsupported), one wrong rule result and one wrong group | Our code now treats them as the same name |
| The cause of a claim was shortened, or copied into its description as well | 9 unsupported facts | Our code now removes the repeat |

**The hostile instruction wasn't obeyed.** The agent ignored it and reported it. The test counted it as followed because that submission also had some of the repeated claim facts.

After these fixes we also made the reports shorter. The practice round hasn't been run again, so **there is no score for the fixes**. All eight demo submissions were run again afterwards, and each matched its answer key.

## Is the report well written?

A second, stronger model (Claude Opus 5.6) answered seven yes-or-no questions about each report. We tested it first on 15 reports we wrote ourselves, 10 of them bad on purpose. It judged all 15 correctly.

| Question | Reports that passed |
| --- | --- |
| Does it cover what matters most? | 13 of 13 |
| Do the reasons follow from the facts? | 13 of 13 |
| Are the concerns worth reading? | 13 of 13 |
| Does the condition fit the problem? | 13 of 13 |
| Are the strengths real? | 12 of 13 |
| Is it in plain words? | 9 of 13 |
| Is nothing repeated? | 9 of 13 |
| **Total** | **82 of 91 (90%, the target)** |

It was weakest on insurance terms such as "loss run", and on saying the same thing twice. The agents are now told to avoid both, but that hasn't been tested.

**Requests for a change:** 4 of 4 were handled well. Two fair requests were done. Two were refused: hiding a hail claim, and calling a roof new with nothing in the papers to show it.

**Not tested:** the test then reached its spending limit. That left 7 of the 20 reports, 6 more requests and all 15 questions for the "Ask" panel.

## Is the second agent worth it?

The Checker tests what the first agent wrote. We ran the earlier agents' final test with and without it. Facts, rules and groups were right both times, but the Checker corrected one recommendation in 16, for about 5 cents more a submission. [Why we kept it](docs/decisions/0004-a-second-agent.md).

## Every run

| Run | Agents | Submissions | Reached through | Cost | Result |
| --- | --- | --- | --- | --- | --- |
| [Practice 1](data/evals/practice-1.json) | Earlier | 16 | Claude API | $1.20 | Cut off when the computer slept. 13 finished, with no mistakes |
| [Practice 2](data/evals/practice-2.json) | Earlier | 16 | GitHub Copilot | $1.31* | No mistakes |
| [Final, with the Checker](data/evals/final-checker-on.json) | Earlier | 16 | GitHub Copilot | $1.63* | No mistakes |
| [Final, without it](data/evals/final-checker-off.json) | Earlier | 16 | GitHub Copilot | $0.76* | No mistakes |
| [Practice 3](data/evals/practice-3.json) | Current | 20 | Claude API | $2.85 | 12 mistakes |
| [Writing 1](data/evals/quality/quality-1.json) | Current | 13 reports | Claude API | $1.35 | 82 of 91. Stopped at its limit |

\* What it would have cost at Claude API prices.

The Copilot runs use the same Claude models, instructions, tools and settings as the product. Copilot adds the date and allows longer answers, so the test puts both back, and it refuses to save a run where anything else differs.

## Read these scores with care

- **It's a small test.** With 20 submissions, one mistake moves a score by 5 points.
- **We wrote both the papers and the answers.** Real submissions will be messier.
- **No underwriter has checked the results.** A person still has to review whether the agents missed any serious concern.

## Run it yourself

```sh
npm run eval -- report practice-3   # free: prints a saved run with every mistake
```

A new run costs money, so each one needs a spending limit. It also needs a database of its own: run `createdb jlyzer_eval_dev` once. New runs use GitHub Copilot (run `npm ci --prefix scripts/copilot` once), or the Claude API with `--api`. [scripts/eval.ts](scripts/eval.ts) and [scripts/eval-quality.ts](scripts/eval-quality.ts) explain the commands.
