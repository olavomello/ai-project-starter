# Security checklist

Read before touching auth, data access, uploads, payments, or anything reachable from the network.

## Before every commit

- No secrets in code, tests, fixtures, logs, or error messages. Secrets come from env vars or a secret manager, and required ones are validated at startup.
- Every external input validated at the boundary with a schema. Fail fast with a clear message; never trust client data, webhooks, or third-party responses.
- Database access parameterized. No string-built SQL, no raw interpolation into queries.
- Output escaped for its sink (HTML, shell, SQL, logs). No `dangerouslySetInnerHTML` / `eval` on user data.
- Authentication and authorization checked on every non-public route, including the ownership check ("is this *their* record?"), not just "is someone logged in".
- CSRF protection on state-changing form routes; CORS allowlist explicit, never `*` with credentials.
- Rate limiting on auth, write, and expensive endpoints.
- Errors return a generic message to the client; stack traces and internals only in server logs.
- Dependencies: no new dependency without asking; audit output reviewed when one is added.
- Secrets on disk: `.claude/settings.json` denies Claude Code's file tools `.env` files (not `.env.example`), `secrets/**`, private keys and certificates. A `.claudeignore` file does nothing; see `docs/guides/claude-code.md`, "Keeping files out of Claude's reach".
- The `ai-dash` mod's **AI Dash** button calls `$.http.fetch` (to `127.0.0.1` only, to see whether the dashboard runs), `$.process.spawn` (`node scripts/ai-dash.mjs`) and `$.process.run` (the OS's own URL opener). The **Update available** button also runs `node scripts/ais-update.mjs` (`check`, and `apply`, which runs `npx github:olavomello/ai-project-starter#main update` and `claude plugin update`) and posts to the dashboard's guarded `/api/shutdown`; `apply` executes code fetched from the starter's `main`, so click it only when you trust that repository. `claude plugin validate mods/ai-dash` lists the mod's calls in its `calls:` line; read it, as for any mod.
- The `ai-dash` mod can also write `docs/pending-decisions.md` (taking an approved row out) and submit prompts to the session (`$.prompt.submit`), for the Pending decisions band and for approvals made in AI Dash. An approval is an instruction to the agent, so AI Dash's `POST /api/decisions/approve` is guarded like its other writes (local Host, JSON, the `X-AI-Dash` header, a body of one id) and only ever queues a prompt built from a row of that file.
- Third-party mods (Claude Code plugins with JavaScript hooks): a mod runs with your permissions, and one with a `tool.check` hook can approve a call this project's own `PreToolUse` hooks blocked. Before installing any mod — including this starter's own `ai-dash` — run `claude plugin validate <dir>` and read its `hooks:` and `calls:` lines.

## Automatic checks and the security agent

- `scripts/security-check.mjs` scans the staged change for exposed secrets (private keys, cloud and API tokens, credentials in URLs, hard-coded passwords) and for secret-looking files (`.env`, keys, certificates, credential files). A `PreToolUse` hook runs it on every `git commit` made through Claude Code and blocks the commit on a finding; `scripts/gate.sh` runs the same scan. Findings carry the file, line, rule and length, never the value. A line with `security-check: ignore` is skipped, for test fixtures and docs. A `git commit -a` is scanned too, including the changes that were not staged. A commit made outside Claude Code (a plain terminal, an editor) has no hook, so `scripts/gate.sh` runs the full `--tracked` scan in CI, where nothing is staged.
- A commit that touches a sensitive path (dependency manifests, CI, infra, migrations, auth, payments, webhooks, uploads, `.claude/`) waits for a review by the `sys-security-check` agent (`docs/agents/sys-security-check.md`).
- Full scans, their reports (`security/SECURITY_LOG_<date>.md`) and the priority-ordered `security/SECURITY_ROADMAP.md` come from that agent, on request. It reports and routes; it never fixes or touches data.

## If something is found

1. Stop the current work.
2. Report severity and blast radius to the Administrator before pushing anything.
3. Fix CRITICAL and HIGH before the commit lands.
4. A leaked secret is treated as compromised: rotate first, then remove from code, then check history and logs for other copies.
5. Search the codebase for the same pattern elsewhere — a class of bug is rarely a single instance.

## Not an agent decision

Disabling a security control, weakening auth for convenience, storing PII in a new place, or changing data retention — all go to the Administrator first.

- AI Dash loads no code from other sites, and its local server sends a Content-Security-Policy that refuses any (`script-src 'self' 'unsafe-inline'`). A CDN package that is tampered with cannot run in the dashboard. Do not add a `<script src>` or an `import()` from a URL: vendor the code or write it in the page.
- The CI workflow (`.github/workflows/gate.yml`) gives the token read access only and pins each action to a full commit sha. Bump a pin on purpose, and keep the version in the trailing comment.
- Optional security layers (`node scripts/security-layers.mjs status`): `ide-rules` (rules for other assistants), `ci` (pull-request audit with lifecycle scripts off, secrets scan, Semgrep) and `devcontainer` (isolated VS Code container). Chosen at setup, adapted to the stack, never applied without being asked. Text rules only ask; hooks, `permissions.deny` and CI enforce.
