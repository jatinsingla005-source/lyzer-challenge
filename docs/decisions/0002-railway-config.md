# Railway is configured in `.railway/railway.ts`

**Decision:** use Railway's Infrastructure as Code file.

**Why:** Railway stops reading `railway.json` and `railway.toml` on 1 January 2027, and new services can't use them.

**Consequences**
- Changes apply only when someone runs `railway config plan`, then `railway config apply`. Deploying the app doesn't change this setup.
- The file owns every variable on its services. `ANTHROPIC_API_KEY` is set by hand on the worker, so it's listed under `ignore`; otherwise applying the file would delete it.
