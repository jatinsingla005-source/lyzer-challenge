# Tarnfield Ledger

Called "Ledger" in the app. It prepares insurance submissions; a person makes every decision.
Shortened from `.github/copilot-instructions.md`. If the two differ, that file wins.

`BUILD_PLAN.md` is the source of truth, but it is long. Don't read it whole: list its headings
with `grep -n '^#' BUILD_PLAN.md`, then read only the section you need. If a request conflicts
with it, stop and ask. `PROGRESS.md` says what is built and what is open.

## How to work
- One phase at a time. Before coding, list the files you will change and the tests you will add.
- Write failing tests first. Never weaken, skip or delete a test to make it pass.
- If unsure, ask. Don't invent requirements. Make small commits with clear messages.
- When you finish, run `npm run verify` (Node 26, Postgres 18), show the output, and say what isn't done.
- Ask before spending money, deleting data or changing the live database.
- Never ask for a key in chat. Never open, print or commit an `.env` file. Check with `npm run env:check`.
- Never use a fake key or a mock to get past a missing key, except in automated tests. Say what is blocked.
- When you need something from me, give exact clicks, names and places.

## Rules that must always hold
- No agent can record a decision or send a file to an underwriter. Outgoing actions are `hold` and need a signed-in person.
- No agent suggests a premium. Feedback and questions never change a fact, a rule result or a calculation.
- Every displayed fact has a verified source, or is marked missing.
- Appetite guide numbers live in data, never in code. Code does all arithmetic, never a model.
- The server enforces permissions through `can` and `viewFor`. Only the six roles in the plan exist.
- Every query is limited to one workspace. Every state change writes an audit event in the same transaction.
- Rule changes need two people and never alter finished files.
- Broker emails come from "Tarnfield Submissions", never "Ledger".
- Every accuracy score shown comes from a saved run.
- The product still works by hand with the agents switched off.
- No fake features. If something isn't finished, remove it and say so.
- Every scenario in section 15 of the plan has a test named with its ID.
- Never log document text, names, emails, prompts with document text, or secrets.

## Code
- Strict TypeScript. No `any`, ignored errors or commented-out code. Validate external input with Zod.
- `src/domain` is pure: no database, network, clock or random values.
- Short, clearly named functions. Add a package only if it saves substantial work, and say why.
- Check current official docs for the Claude API and Next.js. Don't rely on memory.

## Interface
- Use the design tokens and existing components. No one-off colours or sizes, decorative images, nested cards or sparkle icons. One soft gradient behind the page, never inside a card.
- One primary action per screen. Sentence case. Plain words. Remove anything that doesn't help the user decide or act.
- Always build loading, empty, error and no-access states, keyboard access, visible focus and labels.
