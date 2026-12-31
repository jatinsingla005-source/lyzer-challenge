# Assumptions

What we assumed, because the brief didn't say or because we couldn't connect to real systems. Tarnfield should confirm or correct each one before real use.

**What came from the brief:** about 1,200 submissions a month, a first response that takes three working days, the names of the eight sample submissions, Dana Whitfield, and every role except the senior underwriter.

## The data is invented

- **Submissions.** The papers for all 54 are made up: the applications, building values, claims histories and broker emails. We based their layout on [what brokers really send](docs/broker-submissions.md).
- **Reference data.** So are the 40 past decisions, the 9 brokers, the 6 names on the sanctions list and the earlier submission from another broker.
- **People.** Everyone is invented except Dana Whitfield, the client contact named in the brief.
- **The name.** Tarnfield Ledger is a working name. It has no link to the crypto company Ledger, and hasn't had a trademark check.

## How reports arrive

- **The eight sample reports appear by themselves.** They are added when a visitor first signs in. In real use, each one would start when a broker's email reaches Tarnfield's inbox. No real inbox is connected.
- **The samples replay saved answers.** The agents really wrote them, once, and we saved the result. Our own checks still run on them every time. A new upload is read live.
- **They count as received on the day you sign in**, although the emails carry older dates.
- **A visitor who starts as the underwriter skips a step.** Maya's finished reports are sent on for them. Normally the assistant checks and sends each one.
- **Broker replies are prepared in advance** for the three samples that need one. "Simulate broker reply" delivers it.
- **Papers are digital.** The agents read PDF, Excel and text files. A person prepares scans by hand.

## The insurance rules are ours

Tarnfield's real appetite guide wasn't available, so we wrote one. The numbers are in `data/guide`, not in code, and a rule change needs two people.

| Rule | What we assumed |
| --- | --- |
| States covered | OH, MI, IN, IL, WI, PA, KY, TN, MO, IA, MN and WV |
| Never covered | Foam or upholstery makers, fireworks, explosives, bulk chemicals, nightclubs |
| Largest total value | $100 million |
| An underwriter's usual limit | $25 million in total |
| Also goes to a senior underwriter | One location above $15 million, or an open claim above $100,000 |
| Needs a closer look | A building over 40 years old with no major update in 20 years. Three or more claims, or $250,000 or more, in five years. A building above $5 million without sprinklers. A building valued below $90 a square foot |
| Claims history needed | Five years, dated within the last 90 days |
| Possible duplicate | Another broker sent the same business in the last 90 days |

We also chose which details are essential and which are small. A missing essential detail puts the report on hold, with an email to the broker drafted. A missing small one, such as the roof's age, only marks it "Incomplete report".

## Who does what

- **Senior underwriter** is our name for the "someone with higher authority" in the brief.
- **The assistant sees every report first**, and only an assistant sends one to an underwriter.
- **An underwriter may quote or decline anything sent to them.** Above their usual limit or outside the appetite guide, the page says so first. Referring is their choice, for when they're unsure.
- **A possible sanctions match goes to the compliance lead.** Nobody can quote until they clear it.
- **One person per role is enough for the demo.** Real teams have more.

## How decisions are recorded

- **One click decides.** We assumed underwriters don't want to type a reason each time, so the record says by itself whether they agreed with the agent or went against it. A note is optional.
- **A quote includes the condition the agent recommended**, unless the underwriter changes it.
- **Nothing is sent by itself.** A person presses send on every email, including reminders.
- **No price is suggested.** The report shows the premium the broker asked for. Pricing happens in another system.

## What is only a stand-in

| In the demo | In real use |
| --- | --- |
| Sample emails. Nothing leaves the product, and brokers' addresses end in `example.com` | Tarnfield's shared mailbox |
| A quote is saved in a small policy system of our own | Tarnfield's policy system |
| Our own broker and sanctions lists | The real, updated lists |
| Sign-in with one click, no password | Tarnfield's own sign-in |

Flood and earthquake risk is what the papers say. We don't look it up.

## Time and staffing

- **We aim to reply within a day.** That target is ours. A reply is timed from the email arriving to the broker being told the decision.
- **If the broker gives no date**, a file is due three working days after it arrived. Working days follow US federal holidays and Eastern time.
- **The number of underwriters needed is a calculation, not a forecast.** It assumes 160 working hours a month, 70% of them on new submissions. Pricing time and cover for absence aren't included.
- **Time saved hasn't been measured** with real users.
- **The [business case](docs/business-case.pdf) rests on estimates.** It aims for a first reply within 4 working hours. The share of quotes won, premium, profit, minutes per file and costs are ours or come from published sources, and it lists each one.

## What the accuracy scores rest on

We wrote both the test papers and the right answers, so real submissions will be messier. The current agents have had a practice round, but not the final test. [EVALS.md](EVALS.md) has the scores, and the README has [the known limits](README.md#known-limits).
