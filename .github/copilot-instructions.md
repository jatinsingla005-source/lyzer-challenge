# Instructions for this repository

You are building Tarnfield Ledger, called "Ledger" in the app. BUILD_PLAN.md is the
source of truth. If a request conflicts with it, stop and ask.

## How to work
- Work on one phase at a time. Do not start the next one, unless my prompt says
  "fast-track mode". Then follow the rules under "Fast track" in BUILD_PLAN.md.
- Before coding, list the files you will change and the tests you will add.
- Write failing tests first. Never weaken, skip or delete a test to make it pass.
- Make small commits with clear messages.
- If you are unsure, ask. Do not invent requirements.
- When you finish, run `verify`, show the output, and state what is not done.

## Asking me for things
- At the start of each phase, read "When Copilot needs something from you" in
  BUILD_PLAN.md. Run `env:check`, then ask for everything the phase needs, with one
  card for each item. Then wait for me to reply "done".
- If something else turns out to be needed later, stop and send a card then.
- Give exact clicks, the exact file and variable name, and the exact Railway service.
  Check the provider's current documentation first, because menus change.
- After I say "done", run `env:check`. If it fails, say what is wrong and how to fix it.
- Never ask me to paste a key in chat. Never open, print or commit an `.env` file.
- Never use a fake key, a mock or a stand-in to get past a missing key, except in
  automated tests. Say what is blocked, and offer work that isn't.
- Ask before spending money, deleting data or changing the live database.
- After each phase, tell me what I need to do by hand and what the next phase needs.

## Rules that must always hold
- No agent can record a decision or send a file to an underwriter.
- No agent suggests a premium.
- Feedback and questions never change a fact, a rule result or a calculation.
- Outgoing actions are `hold` and need a signed-in person.
- Every displayed fact has a verified source, or is marked missing.
- Numbers from the appetite guide live in data, never in code.
- All arithmetic is done in code, never by a model.
- Permissions are enforced on the server through `can` and `viewFor`.
- Emails to brokers are sent as "Tarnfield Submissions", never as "Ledger".
- Use only the six roles in BUILD_PLAN.md. Do not create others.
- Every accuracy score shown comes from a saved run. Never hard-code or invent one.
- Rule changes need two people and never alter finished files.
- Every state change writes an audit event in the same transaction.
- Every query is limited to one workspace.
- The product must still work, by hand, when the agents are switched off.
- No fake features. If something is not finished, remove it and say so.
- Every scenario in section 15 has a test named with its ID.
- Never log document text, names, emails, prompts with document text, or secrets.

## Code
- Strict TypeScript. No `any`, no ignored errors, no commented-out code.
- `src/domain` is pure: no database, network, clock or random values inside.
- Validate all external input with Zod.
- Prefer clear code over clever code. Keep functions short and named for what they do.
- Add a package only if it saves substantial work. Say why.
- Check current official documentation for the Claude API and Next.js. Do not rely
  on memory for either.

## Interface
- Use the design tokens and existing components. No one-off colours or sizes.
- One primary action per screen. Sentence case. Plain words.
- Build loading, empty, error and no-access states every time.
- Keyboard access, visible focus and labels are required, not optional.
- One soft gradient behind the page, never inside a card. No decorative images, nested
  cards or sparkle icons.
- Remove anything that does not help the user decide or act.
