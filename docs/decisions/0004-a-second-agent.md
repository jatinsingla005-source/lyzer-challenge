# A second agent checks the first one

**Decision:** after the Analyst writes a recommendation, a separate agent, the Checker, tests every statement against the documents. If it disagrees, the Analyst gets one chance to answer. Whatever is still in dispute is shown to the underwriter.

**Why:** an agent that reviews its own work tends to agree with itself. The Checker starts fresh, sees the recommendation as a claim to test, and runs on a different model. It earned its place on the eight samples:
- **Lakefront:** it noticed that nothing says the storm damage was repaired. The Analyst had missed this, and added it.
- **Kessler:** it caught a statement that said more than the documents do.

**Cost:** about 6 to 8 cents a file, out of 9 to 15 cents for the whole analysis.

**What it can't do:** the Checker never picks the recommendation or the group. If it fails or is switched off with `CHECKER_ENABLED=false`, the file carries on and says "Not double-checked".

## What the final test showed

The 16 final submissions were run once with the Checker and once without. Facts, rules and groups were all right both times, as expected: they're decided before it starts.

- **It changed one recommendation.** On Meadowlark, the Analyst wanted to quote although the broker isn't authorised. The Checker objected, and the Analyst changed it to a referral. Without the Checker, the advice stayed at "quote".
- **It raised 9 points on 7 submissions, and the Analyst settled 6.** One added a question worth asking: whether student apartments fit what Tarnfield insures.
- **It isn't always right.** On Pinecrest it doubted a match with another broker's submission because it couldn't see that evidence itself. The underwriter saw it as an open disagreement.
- **It cost $1.63 with it and $0.76 without**, or about 5 cents more a file. It also took about 17 seconds longer.

**So we keep it.** Catching one wrong recommendation in 16 is worth 5 cents a file. But one test of 16 is small, so this is a reason to keep watching it, not proof.

## The same answer each time

Five sample files were run three times each. Every run gave the same group, the same failed rules and the same recommendation. One of the three runs is the saved one that the demo plays back. The other two were made with the Checker off.

This is expected for the group, which our own code works out from the rules. It is real evidence only for the recommendation.
