# 1. The web app and the worker are separate services

**Decision.** One repo and one database, run as two processes. The web app answers people. The worker runs jobs from a queue kept in Postgres (pg-boss).

**Why.** Preparing a file takes minutes and can fail. A page must answer in moments, and a web release must not kill a half-finished run. It also keeps the Claude key on the worker only, so a fault in the web app can't leak it.

**Alternatives.** Doing the work inside a web request (it would time out, and be lost on release). A separate queue such as Redis (one more thing to run, and a job couldn't be saved in the same transaction as the file it belongs to).
