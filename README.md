# Tarnfield Ledger

*Every decision, on the record.*

Turns broker emails into underwriting files that are ready for a decision. Agents read and prepare. A person always decides.

Tarnfield, its brokers and its customers are invented. The full plan is in [BUILD_PLAN.md](BUILD_PLAN.md), and the reasons for choices it doesn't cover are in [docs/decisions](docs/decisions).

## Run it on your computer

You need Node 26 and Postgres 18.

1. `npm ci`
2. Copy the names you need from `.env.example` into `.env.web` and `.env.worker`, and add the values. Git ignores both files.
3. `npm run env:check` says what is missing, without showing any value.
4. `npm run db:migrate`
5. `npm run dev` and, in a second terminal, `npm run worker`

## Check it

`npm run verify` runs everything except the evals: lint, types, unit, integration and browser tests, the build, and a list of planned scenarios without a test. The tests need a database called `ledger_test`. Set `TEST_DATABASE_URL` if yours isn't on port 5433.

## Deploy it

`.railway/railway.ts` describes the database, the web app and the worker.

1. `npx railway login`, then `npx railway link`
2. `npx railway config plan` shows what will change. `npx railway config apply` changes it.
3. In Railway, generate a domain for `web`. Set `APP_URL` to it on both services, and `AUTH_SECRET` on `web`.

## What was left out

| Left out | What there is instead |
| --- | --- |
| Live email | Sample emails and replies, labelled as samples, plus "Upload a submission" |
| 24 practice and 24 final test files | 16 of each, in the same mix |
| Editing agent guidance | It can be read, not changed |
| Inviting people | Six demo people, and reassigning files |
| Emailed alerts and password resets | Problems show on `/api/health` and in the logs. Demo sign-in has no passwords |
| Comparing models | A comparison with the Checker on and off |
