# Deploys run from a computer

**Decision:** upload to Railway with `npm run deploy`, which first runs `npm run verify` and `npm run secrets`. CI runs the checks on every pull request and on `main`, but doesn't deploy.

**Why:** a release goes live only when a person chooses, and Railway doesn't need access to the repository.

**Consequences**
- `npm run deploy` stops if there are uncommitted changes, or if any check fails.
- Merging to `main` doesn't deploy anything.
