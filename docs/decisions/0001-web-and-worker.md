# Web and worker are separate processes

**Decision:** one repo and one Postgres database, but two processes. The web app adds jobs to a queue in Postgres (pg-boss). The worker runs them.

**Why**
- Agents take minutes. A web request shouldn't wait for them, and a deploy or closed tab shouldn't lose their work.
- Only the worker holds the Claude key, so a flaw in the web app can't leak it.
- Queue and data share one database, so a change and its job can be saved together.

**Alternatives:** running jobs inside the web app (lost on every deploy), or a separate queue such as Redis (another service to run, and it can disagree with the database).

**Consequence:** a stopped worker doesn't stop the site. `/api/health` reports it, and jobs wait in the queue. The health check fails only when the database is down, so a stopped worker can't make Railway roll back a healthy web app.
