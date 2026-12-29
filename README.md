<div align="center">

# AI Dash

**The base for every new project is bootstrapped from — agent rules, SemVer, a worktree-isolated agent team, one verification gate, and a self-hosted monitoring dashboard.**

![version](https://img.shields.io/badge/version-0.1.0-blue)
![semver](https://img.shields.io/badge/semver-2.0.0-informational)
![keep a changelog](https://img.shields.io/badge/changelog-Keep%20a%20Changelog-orange)
![primary](https://img.shields.io/badge/primary-Claude%20Code-6b4fbb)
![node](https://img.shields.io/badge/scripts-cross--platform%20Node-339933)

</div>

---

Every new project starts the same way: copy this repo, fill in a handful of knobs, and every agent — human-directed or autonomous — inherits the same rules, the same quality gate, and the same way of spawning and coordinating sub-agents. No project reinvents its own conventions from scratch.

Primary target is **Claude Code**. Also usable by Codex and other agents, since the rules live in a tool-agnostic `AGENTS.md`.

<div align="center">

![Directory structure of what a new project gets](assets/directory-structure.svg)

</div>

## Contents

- [Quick start](#quick-start)
- [The CLI](#the-cli)
- [PROMPTS.md — bootstrapping via an agent instead of the CLI](#promptsmd--bootstrapping-via-an-agent-instead-of-the-cli)
- [What you get](#what-you-get)
- [How it works](#how-it-works)
  - [The gate](#the-gate)
  - [The agent team](#the-agent-team)
  - [Releases (SemVer)](#releases-semver)
  - [Architecture Decision Records (ADRs)](#architecture-decision-records-adrs)
  - [Monitoring dashboard](#monitoring-dashboard)
  - [Session mod (optional)](#session-mod-optional)
  - [Skills](#skills)
  - [Enforcement: hooks, rules, MCP](#enforcement-hooks-rules-mcp)
- [Command reference](#command-reference)
- [Configuration](#configuration)
- [Environment variables](#environment-variables)
- [Troubleshooting](#troubleshooting)
- [Repo layout (this repo itself)](#repo-layout-this-repo-itself)

---

## Quick start

Want AI Dash as a desktop window (Windows, macOS) instead of a browser tab? Jump to [step 7](#7-open-ai-dash-in-its-own-window-optional).

### 1. Create the project

Three ways to do this — same result, pick based on how you work. The first is the easiest if you already work in an AI coding agent.

**With an AI agent (Claude Code, Codex or any coding agent) — recommended.** Open the folder where the project should live in your agent, paste this prompt and answer what it asks, one question at a time. It creates the project from the starter, fills in `AGENTS.md`, makes the first commit and checks the result, leaving the project in the same state as the CLI below. It needs `git` and `node` on the machine, like the CLI.

```text
I want to start a new project from the ai-project-starter template
(https://github.com/olavomello/ai-project-starter). Do the following:

1. Clone https://github.com/olavomello/ai-project-starter.git (main branch,
   unless I tell you to pin a specific tag or ref) into a temporary location,
   and copy its `template/` directory into a new directory named
   <project-directory> (ask me for this name if I haven't given it to you).
2. Ask me these questions, one at a time, and wait for each answer before asking
   the next. Offer the default in parentheses and accept it if I answer blank:
   - Name (default: the project directory's name)
   - Purpose (one line) (default: blank)
   - Stack (default: blank)
   - Administrator (default: blank)
   - Test coverage floor (default: 80%)
   - Max file lines / function lines (default: 800 / 50)
   - Mutation allowed in hot paths — yes/no (default: no)
   - Branch model (default: trunk (`main`))
   - Release cadence (default: on demand)
   - Task token budget S / M / L (default: off)
   - Enable the in-session status mod for Claude Code (measures real tokens and models)? — Y/n (default: yes)
   - Add the optional `untangle-codebase` skill (a full refactor so agents read less and break less)? — y/N (default: no)
   - Optional security layers — any of `ide-rules` (rules for assistants other than Claude Code), `ci` (a pull-request workflow: audit with lifecycle scripts off, secrets scan, Semgrep) and `devcontainer` (an isolated VS Code container, non-root); a list, `all` or `none` (default: `ide-rules,ci`)
3. Write my answers into section 0 of the new project's `AGENTS.md` (the `- Name:`
   / `- Purpose (one line):` / `- Stack:` / `- Administrator:` lines, and the
   `Knobs` table below them, now including the task-token-budget row) — do not
   touch anything else in the file.
4. If I answered yes to the mod question (or blank), run `node scripts/mod.mjs enable`
   inside the new project before the first commit, so it's included in it, and then
   install the plugin once on this machine, because enabling it in settings does not
   download it: `claude plugin marketplace add olavomello/ai-project-starter#main` and
   `claude plugin install ai-dash@ai-project-starter --scope project` run inside the
   project (if `claude` is not on PATH, tell me those two commands instead).
   If I answered yes to the untangle-codebase question, run
   `node scripts/optional-skills.mjs enable untangle-codebase` inside the new project too, before
   the first commit. If I answered no (or blank), do nothing: the skill stays inert in
   `docs/optional-skills/` and can be enabled later with the same command.
   For each security layer I chose, run `node scripts/security-layers.mjs enable <layer>` inside the new
   project before the first commit (it detects the stack from the project's files or the Stack line of
   `AGENTS.md`; if it cannot tell, ask me for it and pass `--stack node|python|go`). If I answered `none`,
   do nothing: the layers stay inert in `docs/optional-security/` and can be enabled later with the same command.
5. Run `node <path-to-the-clone-from-step-1>/cli/bin.js adopt <project-directory>
   --ref <the branch or tag you cloned>` so the project gets
   `.ai-project-starter.json` — the manifest `ai-project-starter update` needs to
   track it later — before the first commit, so the manifest baseline matches
   what's actually committed. This is the same file the CLI's own `init` writes;
   without it I can't later pull starter improvements with `update`.
6. Run `git init`, stage everything, and make the first commit with a message
   like "chore: initialize project from ai-project-starter (agent-guided)".
   Do not mention any AI assistant or tool name anywhere in that commit message
   or in any file you write — this is a hard rule of the starter itself
   (see AGENTS.md section 2 once it exists in the new project).
7. Run `node <path-to-the-clone-from-step-1>/cli/bin.js doctor <project-directory>`
   and report the result (the same structural check `ai-project-starter init` runs
   automatically at the end). It also checks the Claude Code setup (hooks, the mod's pin
   and install, uncommitted setup files); add `--fix` to repair what it can.
8. Run `bash scripts/gate.sh` inside the new project and report the result. On
   Windows, run it with Git Bash (`"C:\Program Files\Git\bin\bash.exe"`), not
   with the `bash` on PATH: in PowerShell that is the WSL stub and fails with
   `execvpe(/bin/bash) failed`. If the script is not executable yet, make it so
   first (not needed on Windows).
9. Tell me the next steps: running the starter agent (`docs/agents/sys-init-starter.md`,
   the project's first prompt, see "Start the project" below), adding a git remote
   and pushing, and reading through the rest of AGENTS.md.

If git isn't available, skip step 6 and tell me so — copy the files and let me
init the repo myself.
```

This is the same prompt as the first entry of [`PROMPTS.md`](PROMPTS.md) (a test keeps the two identical); that file also has the prompt for step 2 and the ones added as the framework grows.

**CLI (Node + git only — works the same on Windows, macOS, Linux):**

```bash
npx github:olavomello/ai-project-starter#main init my-project
cd my-project
```

**Bash script (needs a real `bash` — Git Bash or WSL on Windows):**

```bash
bash <(curl -fsSL https://raw.githubusercontent.com/olavomello/ai-project-starter/main/init-project.sh) my-project
cd my-project
```

Either way: it clones the starter, copies `template/` into `my-project`, runs `git init`, makes the first commit, and validates it with the version gate. Pin a specific starter release instead of `main` by adding it as an argument (`... init my-project --ref v0.1.0` for the CLI, `... my-project v0.1.0` for the script).

**What `init` sets up for you, with nothing to remember afterwards:** the files, a first commit that already contains the Claude Code settings (hooks for the live dashboard, deny rules for `.env` and keys), the agent pointers in `.claude/agents/`, the filled-in `README.md` and `AGENTS.md` section 0, and, if you accept the default "yes" to the session-mod question, the ai-dash plugin installed on this machine (it runs `claude plugin install` itself, or prints the two commands when `claude` isn't on PATH). The final `doctor` check tells you if any link of that chain is missing, and `ai-project-starter doctor --fix` repairs it.

The CLI additionally asks a few questions right there in the terminal — name, purpose, stack, administrator, the knobs — and writes the answers into `AGENTS.md` before the first commit, so step 2 below is already done. Pass `--no-prompt` to skip that and fill it in yourself later (it's also skipped automatically when there's no terminal to prompt in, e.g. piped input or CI).

If the starter repo is private, neither the CLI nor the bash script above can authenticate — clone it first and run locally instead (the agent prompt works as long as the agent's machine can clone the repo with your git credentials):

```bash
git clone https://github.com/olavomello/ai-project-starter.git
node ai-project-starter/cli/bin.js init my-project        # or:
bash ai-project-starter/init-project.sh my-project
```

> **Windows and the bash script:** `init-project.sh` needs a real `bash`. If yours is broken, use the CLI above instead — it only needs `git` and `node`, both of which run natively on Windows. `bash .claude/skills/semver-release/scripts/check-version.sh` inside a generated project still needs bash either way, but everything else (`gate.sh`'s Node steps, `ai-log.mjs`, `ai-report.mjs`) is plain Node.

### 2. Run the starter agent

Every new project ships with one agent, `docs/agents/sys-init-starter.md` — the **Starter**, with the highest hierarchy among agents (below you). It runs the project's first prompt so everything else works: it fills in the identity and `README.md`, asks the two agent-policy questions (`auto_agents`, `main_merge`), sets up and runs the gate, writes the first repo map, proposes an agent team for your approval and creates it, and commits. Then it asks whether to remove itself. Open Claude Code in the project and say:

```text
Run the starter agent: read docs/agents/sys-init-starter.md and follow it end to end.
```

It skips whatever the CLI already filled in. If you would rather do it by hand, the part it automates first is section 0 of `AGENTS.md`:

Name, purpose, stack, administrator, and the knobs (coverage floor, file-size limits, branch model). Agents read these instead of assuming defaults — a wrong value here becomes a wrong rule everywhere else. Skip this step if you used the CLI interactively (step 1 already did it) or used the [PROMPTS.md bootstrap prompt](#promptsmd--bootstrapping-via-an-agent-instead-of-the-cli) with an agent.

### 3. Point the gate at your stack

```bash
bash scripts/gate.sh
```

> **Windows:** in PowerShell, `bash` resolves to the WSL stub and fails with `execvpe(/bin/bash) failed` unless you have a Linux distro installed. Use **Git Bash** instead (installed with Git for Windows): open it in the project folder and run the same command, or from PowerShell run `& "C:\Program Files\Git\bin\bash.exe" scripts/gate.sh`. The same goes for every `bash scripts/...` command in this README and for the `.claude/hooks/*.sh` hooks.

It auto-detects npm, Deno, pyproject and Cargo scripts for format/lint/types/test. Steps it can't detect are **skipped**, not failed. To correct or disable a step:

```bash
cp .agents/gate.conf.example .agents/gate.conf
# FORMAT="npm run format"
# TYPES="skip"
```

`scripts/gate.sh` is the **only** verification command agents should run. Add your stack's setup steps (install, build, etc.) to `.github/workflows/gate.yml` before the gate step.

### 4. Add the remote and push

```bash
git remote add origin git@github.com:<you>/my-project.git
git push -u origin main
```

### 5. Work

Open the project in Claude Code. `CLAUDE.md` imports `AGENTS.md`, so every session starts with the rules and the vendored skills in `.claude/skills/` already loaded.

At the start of the first plan, Main asks two questions once and records the answers in `AGENT_TEAM.md`:

- **`auto_agents`** — may agents create other agents to parallelize work?
- **`main_merge`** — may Main merge the PRs it classifies as safe (docs/tests/formatting only), or does every PR wait for you?

Agents never bump `VERSION` or create tags on their own — they report a `version-impact` line and you decide.

### 6. Keep the project current (optional)

A project created with the CLI carries a `.ai-project-starter.json` manifest. Later, pull starter improvements in without hand-copying files:

```bash
npx github:olavomello/ai-project-starter#main update --dry-run   # see what would change
npx github:olavomello/ai-project-starter#main update             # apply it
```

It only ever touches a file the project hasn't customized since the last sync — anything else is flagged, never silently overwritten (see the CLI's own [README](cli/README.md) for exactly how). A project created with `init-project.sh` (no manifest yet) can opt in with `ai-project-starter adopt` first.

### 7. Open AI Dash in its own window (optional)

AI Dash normally opens in a browser tab. To get it as a window of its own, with a tray icon and system notifications when an agent finishes or a decision is waiting, run this inside a project:

```bash
node scripts/ai-dash-app.mjs
```

That is the whole installation. The first run downloads a small native program (the *desktop shell*) once per machine into a cache shared by all your projects, checks its SHA-256 and opens the window; every later run downloads nothing, and a newer version is fetched in the background at most once a day. It needs only the Node you already have for the project. The shell is a window around the project's own dashboard: all the data and logic stay in the project's scripts.

| Platform | File it downloads | Size | State |
|---|---|---|---|
| **Windows 10 / 11** (x64) | [`ai-dash-desktop-win-x64.exe`](https://github.com/olavomello/ai-project-starter/releases/download/desktop-v0.1.0/ai-dash-desktop-win-x64.exe) | 0.65 MB | Tested end to end |
| **macOS, Apple Silicon** (M1 and later) | [`ai-dash-desktop-mac-arm64.tar.gz`](https://github.com/olavomello/ai-project-starter/releases/download/desktop-v0.1.0/ai-dash-desktop-mac-arm64.tar.gz) | 0.46 MB | Built, **not tested yet** |
| **macOS, Intel** | [`ai-dash-desktop-mac-x64.tar.gz`](https://github.com/olavomello/ai-project-starter/releases/download/desktop-v0.1.0/ai-dash-desktop-mac-x64.tar.gz) | 0.49 MB | Built, **not tested yet** |

All of them are on the [release page](https://github.com/olavomello/ai-project-starter/releases/tag/desktop-v0.1.0), next to [`SHA256SUMS`](https://github.com/olavomello/ai-project-starter/releases/download/desktop-v0.1.0/SHA256SUMS) and `latest.json` (the list the launcher reads). You do not need to download these by hand: the command above picks the right one for your machine. The links are for checking what is published or for an offline copy. The program takes its address and title from the launcher, so opened on its own (double-click) it only shows a short message saying so (version 0.1.1 and later; version 0.1.0 showed nothing at all).

Things worth knowing:

- **While this repository is private**, the download needs your GitHub login: set `GH_TOKEN`, or be signed in with the `gh` CLI. Without one, or offline, or with `--no-shell`, the same command opens the dashboard in Edge or Chrome app mode (a window without tabs or address bar) and, failing that, in your default browser, so it always works.
- **The programs are not code-signed.** On Windows an antivirus or SmartScreen may question the first run; the launcher only runs a file whose hash matches the one CI published. Windows also needs the WebView2 runtime, which ships with Windows 10 and 11.
- **macOS is built but nobody has run it yet.** If macOS refuses to open a copy you downloaded in a browser, that file carries the "downloaded from the internet" mark; the launcher downloads without it, so use the command above, or clear the mark by hand with `xattr -d com.apple.quarantine <file>`. Apple Silicon takes the `arm64` build, older Macs the `x64` one; the launcher chooses.
- **Linux** gets the browser fallback; there is no shell for it.
- **Several projects at once** are fine: each gets its own window and its own port. Options such as `--no-shell`, `--check` and `--update`, and the design: [`template/ai-dash/README.md`](template/ai-dash/README.md#in-its-own-window), [`desktop/README.md`](desktop/README.md) and [ADR 0005](template/docs/adr/0005-offer-ai-dash-as-a-small-desktop-window-downloaded-on-first-use.md).

---

## The CLI

`cli/` is a small, zero-dependency Node package with five commands — it exists specifically so bootstrapping and updating a project never require `bash` (only `node` and `git`, both native on Windows):

| Command | Does |
|---|---|
| `init <dir>` | Same as `init-project.sh`, without the bash requirement. Interactively fills `AGENTS.md` section 0 when run in a terminal (`--no-prompt` to skip), including whether to turn on the optional session mod (`--mod`/`--no-mod` to decide non-interactively) and the optional `untangle-codebase` skill (`--untangle`/`--no-untangle`) The optional security layers are asked too (`--security <list\|all\|none>` / `--no-security`). |
| `update [dir]` | Pulls starter improvements into an already-created project — conservatively, see above |
| `adopt [dir]` | Registers a project made with `init-project.sh` (or by hand) so `update` can track it |
| `doctor [dir] [--fix]` | Structural health check — required files, valid `VERSION`, changelog shape, each `docs/agents/*.md` well-formed — plus the Claude Code setup the dashboard needs: live-agent hooks, `.env` deny rules, the session mod's pin and whether its plugin is installed, uncommitted setup files. `--fix` repairs what is safe and never commits |
| `mod <status\|enable\|disable> [dir]` | Turns the optional `ai-dash` session mod on or off by editing `.claude/settings.json` — the one implementation of that toggle, shared with `ai-dash`'s Settings area |

Not published to npm yet — run it via `npx github:olavomello/ai-project-starter#main <command>` or clone and run `node ai-project-starter/cli/bin.js <command>` directly. Full command flags and the exact three-way sync rules `update` follows: [`cli/README.md`](cli/README.md).

The `template/` repo stays the source of truth either way — the CLI only wraps it. The repository is MIT-licensed ([`LICENSE.md`](LICENSE.md)), and the manifests (`package.json`, `cli/package.json`, `desktop/Cargo.toml`) say `MIT` to match; `npm publish` of the CLI no longer waits on a license.

---

## PROMPTS.md — bootstrapping via an agent instead of the CLI

Some people never leave their agent's chat to run a CLI command. [`PROMPTS.md`](PROMPTS.md) at the repo root is the prompt-based equivalent of the CLI: a maintained, copy-pasteable library of prompts for working with a project built on this starter, starting with one that bootstraps a brand-new project — clone the starter, fill in `AGENTS.md` section 0 by asking you the same questions the CLI's guided `init` asks, and get the project ready to work on — entirely by pasting a prompt into an agent instead of running `node`.

It grows over time: as the framework gains capabilities, useful prompts for driving them get added here too, each dated so you can tell what's current. Always Markdown, one prompt per entry, following a fixed template so entries stay easy to scan and diff.

---

## What you get

Visual version at the top of this page ([`assets/directory-structure.svg`](assets/directory-structure.svg)); text version for copy-pasting below:

```text
README.md                         project README (name/purpose/stack filled by init; ends with "Powered by AIS")
AGENTS.md                         rules for all agents (tool-agnostic, ~130 lines, always loaded)
AGENT_TEAM.md                     how agents create and coordinate other agents
CLAUDE.md                         imports AGENTS.md for Claude Code
VERSION                           0.0.1
CHANGELOG.md                      Keep a Changelog, starts with [Unreleased]
PROMPTS.md                        library of prompts for bootstrapping/working via an agent instead of the CLI

scripts/gate.sh                   one command: format, lint, types, tests, agent team, version gate
scripts/agent-team.sh             create agents, worktrees, PRs; classify and check
scripts/ai-log.mjs                record one execution (Node, cross-platform)
scripts/ai-report.mjs             aggregate the log into ai-dash/data.json
scripts/adr.mjs                   create/list/link Architecture Decision Records (Node, cross-platform)
scripts/mod.mjs                   toggle the optional ai-dash session mod (.claude/settings.json)
scripts/optional-skills.mjs       enable/disable the optional skills shipped in docs/optional-skills/ (untangle-codebase)
scripts/security-layers.mjs       enable/disable the optional security layers shipped in docs/optional-security/ (ide-rules, ci, devcontainer), adapted to the stack
scripts/skills.mjs                list, create and validate skills (YAML frontmatter); records usage for "last usage"
scripts/ai-dash.mjs               local server for ai-dash/, incl. the Settings area's API and /api/live
scripts/ai-dash-app.mjs           opens AI Dash in its own window (small desktop shell, or Edge/Chrome app mode); installs and updates the shell itself
scripts/agent-live.mjs            SubagentStart/Stop hook: records which agents run; feeds the Live panel
scripts/decisions.mjs             reads docs/pending-decisions.md and approves items for AI Dash (the mod hands them to the session)
scripts/agents-sync.mjs           keeps .claude/agents/ (Claude Code's subagent list) in step with docs/agents/
scripts/agents-status.mjs         turns an agent on or off: rewrites its Status line and syncs .claude/agents/ (AI Dash's Agents card)
scripts/tasks.mjs                 the task taxonomy with a status per task, and `start`/`done` markers (AI Dash's Tasks card)
scripts/prices.mjs                reads and edits docs/model-prices.json (AI Dash > Settings > Model prices)
scripts/ais-update.mjs            checks for a newer starter and applies the update (the mod's Update button)
scripts/security-check.mjs        scans what is about to be committed for exposed secrets; the commit hook and the gate run it
scripts/security-score.mjs        reads security/SECURITY_ROADMAP.md: items fixed and open, and the Dash Shield score (AI Dash's Security page)

ai-dash/                          static monitoring page, deployable to Vercel with zero config
docs/tasks.md                     fixed task taxonomy used by the log and listed in AI Dash's Tasks card
docs/model-prices.json            starting prices (average list prices, dated) — edit them in AI Dash > Settings > Model prices
docs/agents/                      one committed file per agent; ships with sys-init-starter.md (one-time, removed after setup) and sys-security-check.md
security/                         the security agent's reports: SECURITY_LOG_<date>.md per scan and the incremental SECURITY_ROADMAP.md
.claude/agents/                   generated Claude Code subagent pointers for docs/agents/ (they show up as @agent-<name>)
docs/guides/                      loaded on demand: security, efficiency, delegation, claude-code
docs/repo-map.md, decisions.md    agent cache, committed
docs/adr/                         Architecture Decision Records — template.md + 0001-..., 0002-..., ...

.claude/skills/semver-release/    release workflow: bump.sh + check-version.sh
.claude/skills/photo-generation/  photorealistic images via OpenAI image generation
.claude/settings.json             hooks: protect VERSION/CHANGELOG, block force-push
.claude/hooks/                    the hook scripts settings.json calls
.claude/rules/security.md         auto-loads docs/guides/security.md on a matching path

.agents/                          local runtime state (git-ignored): worktrees, locks, raw log
.agents/README.md                 what actually lives here, and why it's separate from docs/agents/
.github/workflows/gate.yml        CI: runs the gate on every push/PR
.mcp.json.example                 scaffolding for project-scoped MCP servers — copy to .mcp.json to use
```

`AGENTS.md` stays short on purpose — it's loaded into **every** session. Everything else is read only when the task actually touches it, which is the whole point of the layered-context design (see `docs/guides/efficiency.md`).

**Two folders both mention agents and are easy to confuse:**

| | `docs/agents/` | `.agents/` |
|---|---|---|
| Committed? | Yes | No (git-ignored, except `README.md`) |
| Holds | Each agent's identity — name, scope, rules | Runtime state — worktrees, locks, the raw execution log, local gate overrides |
| Changes when | You create/edit an agent | Any agent runs, syncs, or logs |

---

## How it works

### The gate

`scripts/gate.sh` is the single entrypoint every agent runs instead of reasoning about whether the code is correct:

```
format → lint → types → test → security (staged secrets) → agent-team check → version gate
```

Each step auto-detects your stack and is skipped (not failed) if nothing matches. A failing gate blocks the commit — agents fix the cause, never the gate itself. Add `--release` before tagging to also enforce the changelog/tag rules.

### The agent team

Main has autonomy to spawn sub-agents for genuinely parallel work, and sub-agents can spawn their own — up to a depth of 3, four concurrent per project, three per parent. **Every agent works in its own git worktree, never the shared tree**, and finishes with a PR that Main reviews:

```bash
bash scripts/agent-team.sh new dev-api-tester "Writes contract tests for the orders API" "tests/api/**,src/orders/**"
bash scripts/agent-team.sh start dev-api-tester    # branch + worktree
#   ... agent works in .agents/worktrees/dev-api-tester ...
bash scripts/agent-team.sh finish dev-api-tester   # rebase, gate, push, open PR
bash scripts/agent-team.sh cleanup dev-api-tester  # after merge
```

No agent merges its own work. A PR is classified `mechanical` (docs/tests/formatting only, no sensitive path, under 400 lines) or `administrator` by the script — never by an agent's own judgement — and only Main may merge, and only when `main_merge: true`. Full charter, spawn limits and the sensitive-path list: `AGENT_TEAM.md`.

### Releases (SemVer)

`VERSION` is the single source of truth, SemVer 2.0.0, no `v` prefix. Agents never touch it — they report `version-impact: none|patch|minor|major` and a one-line changelog entry to Main, who runs the **`semver-release`** skill to bump, promote `[Unreleased]`, validate and tag. See the bump table in `AGENTS.md` section 3.

### Architecture Decision Records (ADRs)

A change that affects the overall architecture — a new external dependency, a changed data model, a new service or integration boundary, a changed deployment model — gets an ADR (`AGENTS.md` section 2 requires it). One Markdown file per decision in `docs/adr/`, numbered sequentially, following [Michael Nygard's template](docs/adr/template.md) and the conventions of [npryce/adr-tools](https://github.com/npryce/adr-tools) — reimplemented here as `scripts/adr.mjs` (Node, no dependency on that project or on bash):

```bash
node scripts/adr.mjs new "Use Postgres for the orders service"
node scripts/adr.mjs new "Switch to event sourcing" --supersedes 0003   # cross-links both files
node scripts/adr.mjs list
node scripts/adr.mjs toc --write   # writes docs/adr/README.md
```

Superseding never deletes a decision — the old ADR is marked `Superseded by` and links forward, the new one links back, so the record of *why* stays intact.

### Monitoring dashboard

`scripts/gate.sh` logs every run itself — no manual step, and it can never affect the gate's own pass/fail result:

```
gate runs  →  appends to .agents/log/executions.jsonl  →  refreshes ai-dash/data.json
```

Set `AILOG_*` environment variables before the gate for richer entries (task type, agent, model, token counts) instead of a bare pass/fail:

```bash
AILOG_TASK_TYPE=fix-bug AILOG_AGENT=dev-api-tester AILOG_MODEL=claude-opus-5 \
AILOG_TOKENS_IN=18420 AILOG_TOKENS_OUT=2310 AILOG_CACHE_READ=15200 \
  bash scripts/gate.sh
```

Both the log and `ai-dash/data.json` resolve to the repo's **shared git root**, not the current directory — every worktree writes to the same files, so parallel agents never fragment the data.

`ai-dash/` (named to avoid colliding with a project's own `dashboard/` folder) is a dependency-free static page (no build, no framework) showing tokens, cache reuse, gate first-pass rate, cost, and per-agent/per-task activity, light and dark. Deploy it on Vercel with **Root Directory** set to `ai-dash` — nothing else to configure.

**The aggregate holds counts only** — no prompts, no file paths, no source content — and task names come from the fixed taxonomy in `docs/tasks.md` for exactly that reason, since a Vercel deployment is public by default. Turn on Deployment Protection before the first deploy if the project is client work; details in `ai-dash/README.md`. The cost uses the prices in `docs/model-prices.json` (rounded starting points, editable in AI Dash > Settings); check them against each provider's pricing page.

**Viewed locally, `ai-dash/` is a working dashboard, not just a page.** `node scripts/ai-dash.mjs` serves it on `127.0.0.1` (a local-only server: it refuses any request whose `Host`/`Origin` isn't `127.0.0.1`) and adds, on top of the counts above:

- **Live agents and Agents**, side by side under the KPI cards. *Live agents* shows who is running right now, for how long, what each is doing (click the console icon for its latest tool calls) and what finished recently; *Agents* lists every agent that logged work, and clicking one opens its description and an **on/off switch** that rewrites the `Status` line of `docs/agents/<name>.md` and syncs `.claude/agents/`, so Claude Code lists or stops listing it. Fed by the `SubagentStart`/`SubagentStop` hooks ([ADR 0004](template/docs/adr/0004-show-live-subagent-activity-from-claude-code-hooks.md)); it counts agents that announced their start, so background commands are not included and Claude Desktop may show more tasks.
- **Usage and activity** (tool calls per hour, day, week or month), **Tasks** (the types in `docs/tasks.md`, in order, marked *agent working*, *in progress*, *recent* or *idle*; a task is marked with `node scripts/tasks.mjs start <task_type> --agent <name>`), and **Recent executions**.
- **Settings** (gear icon): five **themes** (kept in the browser), **Model prices** (edit `docs/model-prices.json` from the page), the optional session mod's switch (it reads and writes `.claude/settings.json`) and, inside the desktop window, notifications.
- **Skills** (book icon): each skill's name, description, creation date and last usage, with a valid/invalid badge for its YAML header. *Last usage* comes from a local, git-ignored usage log (a `PostToolUse` hook records skill uses), never from editing the files, so there are no merge conflicts between worktrees. Served from your working tree by the local server only; never published, since skill text isn't part of the counts-only aggregate.
- **Pending decisions**: the items of `docs/pending-decisions.md`, each with an Approve button.
- **Its own window**: `node scripts/ai-dash-app.mjs` opens the dashboard as a window of its own, with a tray icon and native notifications on Windows ([ADR 0005](template/docs/adr/0005-offer-ai-dash-as-a-small-desktop-window-downloaded-on-first-use.md), [`desktop/`](desktop/README.md)).

Opening `ai-dash/index.html` through `npx serve` or a static host still works: everything above that needs the local server stays hidden, and Settings falls back to showing the commands to run instead of live switches. Details of every endpoint and card: [`template/ai-dash/README.md`](template/ai-dash/README.md).

**Real usage numbers instead of mostly zeros.** Getting the `AILOG_*` variables right by hand is easy to forget. The optional `ai-dash` session mod (next section) measures them for real, straight from Claude Code, and hands them to this same pipeline — nothing about the gate or the log format changes, the zeros just stop being zeros.

**Security page and the Dash Shield score.** When the local server runs, the menu gains a **Security** entry (a shield icon). It lists everything `sys-security-check` assessed, **what is already fixed and what is still to fix** (priority, where, owner, the log that found or closed it), under the **Dash Shield**, a 0 to 100 score: 100 minus 40 per open P0, 20 per P1, 8 per P2 and 3 per P3, with an open P0 capping it at 25, an open P1 at 70 and a last scan older than 30 days at 80. Fixing an item removes its penalty. A project with no scan yet shows "not scanned yet" instead of 100: an empty roadmap that was never filled in is not a safe project. The Dash Shield also stays pinned in the sidebar (a small chip on narrow screens), so the score is visible while agents run; click it to open the page. The data comes from `security/SECURITY_ROADMAP.md` through `GET api/security`, local only: file locations and findings are never written to `data.json`, which is published, so under static hosting the entry is simply absent. `node scripts/security-score.mjs` prints the same numbers in a terminal.

### Session mod (optional)

An opt-in Claude Code plugin, `ai-dash` (`mods/ai-dash/`), that reads real per-turn token, cache and tool-call usage from the engine itself and draws one compact row above the prompt, an icon before each item (branch, tokens against the budget, cache ratio, last gate result, task size, agent worktrees against the limit of four — they stay on disk after an agent finishes, so the number can exceed the agents actually running). It hands the measured numbers to `ai-log.mjs` through a per-branch file, ahead of `AILOG_*` variables but behind an explicit flag, so enabling it is the only thing that changes — the log format and the dashboard it feeds stay the same. Off by default, and inert outside a git repository with `scripts/gate.sh`. Turn it on or off with `node scripts/mod.mjs enable|disable`, the CLI's `mod` command, or the dashboard's Settings switch above — all three edit the same `.claude/settings.json` key. Full details, what it reads and writes, and known limitations: [`mods/ai-dash/README.md`](mods/ai-dash/README.md); the design rationale: [ADR 0003](template/docs/adr/0003-measure-real-session-usage-with-an-optional-claude-code-mod.md); day-to-day usage (the `/budget` command, turning it on for Claude Code specifically): `docs/guides/claude-code.md`.

### Skills

Two skills are vendored in the template and travel with every project (`.claude/skills/`, committed):

| Skill | Does |
|---|---|
| `semver-release` | Decides the bump, updates `VERSION` and manifests, promotes `[Unreleased]`, validates, prepares the tag |
| `photo-generation` | Routes photorealistic images to OpenAI; non-photographic assets (icons, diagrams, UI, charts) stay with Claude |

**Optional: `untangle-codebase`.** A third skill, the published [untangle-codebase](https://buildwithclaude.com/skill/untangle-codebase) from [caldoai/skills](https://github.com/caldoai/skills) (MIT, shipped unmodified with its license and a `SOURCE.md`). Run on purpose with `/untangle-codebase [area]` (it never starts by itself), it refactors the codebase to the end: it lists every hidden link, needless link and surplus piece without changing anything, redesigns from first principles, fixes the list and has subagents re-check, offering to also drop comments that only restate code and tests that could not catch a bug. It ships inert in `docs/optional-skills/untangle-codebase/` and is applied only if you say yes to its question at setup (`init` asks it, right after the session-mod question, default no; `--untangle` / `--no-untangle` answer it outright; the bootstrap prompt asks it too). Later, `node scripts/optional-skills.mjs enable untangle-codebase` (or `disable`, which leaves a skill you edited alone) switches it on or off; `status` lists what is available.

**Optional security layers.** Three setup choices that ship inert in `docs/optional-security/` and are applied only when you pick them (`init` asks right after the untangle question, with `ide-rules,ci` as the default; `--security ide-rules,ci,devcontainer|all|none` / `--no-security` answer it outright; the bootstrap prompt asks it too; with `--no-prompt` and no flag, none is applied):

| Layer | What it adds | Cost |
|---|---|---|
| `ide-rules` | `.cursorrules` and `.github/copilot-instructions.md`: no dependency changes without asking, no `curl \| sh`, no `eval`/`exec`, no obfuscation, no secrets. For assistants that do not read `AGENTS.md`; Claude Code already has it plus hooks and `permissions.deny`, which enforce what text only asks. | None |
| `ci` | `.github/workflows/ai-security-check.yml` on pull requests: install with lifecycle scripts off (`npm ci --ignore-scripts`; wheels-only for Python), dependency audit, the exposed-secrets scan over every tracked file, and Semgrep (as a warning first). Actions pinned to commits, read-only token. Socket.dev is a GitHub App, not a step here. | A few minutes per PR; `--ignore-scripts` breaks packages that need an install script |
| `devcontainer` | `.devcontainer/devcontainer.json`: non-root user, `--cap-drop=ALL`, `no-new-privileges`, no extra mounts. VS Code and Docker only. | Slower; can break tools that need privileges or Docker inside |

The stack (node, python, go) is read from `package.json` / `pyproject.toml` / `go.mod` or the Stack line of `AGENTS.md`; if it cannot be told, the layer says so and asks for `--stack` instead of guessing. Later, `node scripts/security-layers.mjs enable <layer|all> [--stack ...]` (or `disable`, which leaves a file you edited alone; `status` lists the layers). It never overwrites a different existing file without `--force`.


Account-level and plugin skills are **referenced, not copied** — vendoring them would duplicate files that already load automatically. `AGENTS.md` section 6 tells agents when to reach for `dataviz` (charts), `frontend-design` (UI), `skill-creator` (capturing a repeated procedure) and `deep-research`; if one isn't installed, the agent just works without it. Project-specific skills you write later belong in the project's own `.claude/skills/`; promote one to the starter only when it applies to every project.

### Enforcement: hooks, rules, MCP

A rule an agent is only *told* about can be forgotten or skipped. `.claude/settings.json` turns the two rules most worth never missing into Claude Code hooks — deterministic shell checks that run regardless of model, permission mode, or whether anyone's watching ([ADR 0002](docs/adr/0002-enforce-project-rules-with-claude-code-hooks-instead-of-convention-only-text.md)):

| Hook | Blocks |
|---|---|
| `.claude/hooks/protect-version.sh` | Editing `VERSION` directly, or introducing a new release heading in `CHANGELOG.md`, through the `Edit`/`Write` tools. The sanctioned release path (`.claude/skills/semver-release/scripts/bump.sh`) still works — it writes through the shell, not through those tools. |
| `.claude/hooks/block-force-push.sh` | Any `git push` with `--force`, `--force-with-lease`, or `-f`. |

`.claude/rules/security.md` is a path-scoped rule (auth, api, routes, middleware, payment, webhook, upload, migrations, `.sql`, `.env*`) that loads `docs/guides/security.md` automatically the moment a matching file is opened, instead of depending on the agent choosing to go read it. The path patterns are heuristic by design — the starter is stack-agnostic, so they can't be exact.

`.mcp.json.example` is scaffolding, not a live config — the starter itself depends on no MCP server. Copy it to `.mcp.json` and fill in real servers (GitHub, a database, Playwright, …) when a project built on this starter needs one; Claude Code reads `.mcp.json` at session start and every teammate who clones the repo gets a one-time approval prompt for it.

A Claude Code **mod** (a plugin with JavaScript hooks — `ai-dash` above, or any other) runs with your own permissions, and one with a `tool.check` hook can approve a call these project hooks blocked — a different trust boundary from a rule or a skill. `docs/guides/security.md` has the checklist to run (`claude plugin validate <dir>`, read its `hooks:`/`calls:` lines) before installing any mod, this starter's own included.

---

## Command reference

| Task | Command |
|---|---|
| Verify everything | `bash scripts/gate.sh` |
| Verify + release-mode checks | `bash scripts/gate.sh --release` |
| See the agent team | `bash scripts/agent-team.sh list` |
| Create a new agent | `bash scripts/agent-team.sh new <name> "<description>" "<owned paths>"` |
| Start an agent in its worktree | `bash scripts/agent-team.sh start <name>` |
| Sync an agent's branch onto `main` | `bash scripts/agent-team.sh sync <name>` |
| Classify a branch's diff | `bash scripts/agent-team.sh classify <name>` |
| Gate it and open its PR | `bash scripts/agent-team.sh finish <name>` |
| Remove a finished agent's worktree | `bash scripts/agent-team.sh cleanup <name>` |
| Declare intent on paths | `bash scripts/agent-team.sh claim <name> "<paths>"` |
| Release a claim | `bash scripts/agent-team.sh release <name>` |
| Validate every agent file | `bash scripts/agent-team.sh check` |
| Log one execution manually | `node scripts/ai-log.mjs --task-type <type> ...` |
| Refresh the dashboard manually | `node scripts/ai-report.mjs` |
| Create an ADR | `node scripts/adr.mjs new "<title>"` |
| Supersede an ADR | `node scripts/adr.mjs new "<title>" --supersedes <NNNN>` |
| List all ADRs | `node scripts/adr.mjs list` |
| Regenerate the ADR index | `node scripts/adr.mjs toc --write` |
| Check the session mod's on/off state | `node scripts/mod.mjs status` |
| Turn the session mod on / off | `node scripts/mod.mjs enable` / `node scripts/mod.mjs disable` |
| Serve the dashboard locally, with Live agents, Settings and Skills | `node scripts/ai-dash.mjs` |
| Open the dashboard in its own window (tray, notifications on Windows) | `node scripts/ai-dash-app.mjs` |
| List skills (name, description, created, last usage) | `node scripts/skills.mjs list` |
| Create a skill with complete frontmatter | `node scripts/skills.mjs new <name> "<description>"` |
| Validate every skill's YAML frontmatter | `node scripts/skills.mjs check` (also run by the gate and `doctor`) |
| See release state | `bash .claude/skills/semver-release/scripts/bump.sh status` |
| Cut a release | ask Claude to run the `semver-release` skill |
| Generate a photo | ask Claude — it uses the `photo-generation` skill |

## Configuration

All of it lives in two committed files — nothing is hidden in code:

**`AGENTS.md` §0 — project knobs**

| Knob | Meaning |
|---|---|
| Test coverage floor | Minimum coverage agents must hold the line at |
| Max file / function lines | Size limits that trigger a split |
| Mutation allowed in hot paths | Whether measured local mutation is acceptable |
| Branch model | e.g. trunk (`main`) |
| Release cadence | e.g. on demand |
| Task token budget S / M / L | `off`, or three numbers (e.g. `40000 / 120000 / 300000`) the optional session mod warns against |

**`AGENT_TEAM.md` — team behavior**

| Setting | Values | Meaning |
|---|---|---|
| `auto_agents` | `true` / `false` / `disabled` / `ask` | May any agent spawn sub-agents without approval? |
| `main_merge` | `true` / `false` / `ask` | May Main merge PRs the script classifies as `mechanical`? |

Both default to `ask` — Main asks once, at the start of the first plan, and records the answer.

Local, per-machine overrides for the gate itself go in `.agents/gate.conf` (copy from `.agents/gate.conf.example`); this file is git-ignored on purpose.

The optional session mod's on/off state is the one setting that lives outside these two files, in `.claude/settings.json` (`enabledPlugins`) — see [Session mod (optional)](#session-mod-optional). Toggling it is why `ai-project-starter update` may start flagging that file as project-customized; `cli/README.md` has the details.

## Environment variables

| Variable | Used by | Purpose |
|---|---|---|
| `AILOG_TASK_TYPE`, `AILOG_AGENT`, `AILOG_MODEL`, `AILOG_SIZE` | `ai-log.mjs` (via `gate.sh`) | Identify the execution being logged |
| `AILOG_TOKENS_IN`, `AILOG_TOKENS_OUT`, `AILOG_CACHE_READ`, `AILOG_CACHE_WRITE`, `AILOG_TOOL_CALLS`, `AILOG_DURATION` | `ai-log.mjs` | Usage numbers for the dashboard |
| `AILOG_PR`, `AILOG_OUTCOME` | `ai-log.mjs` | PR classification / final outcome, once known |
| `AI_DASH_HOME`, `AI_DASH_NO_SHELL`, `AI_DASH_NO_UPDATE`, `AI_DASH_NO_APPMODE` | `ai-dash-app.mjs` | Where the desktop shell is cached (default: a machine-wide folder), and switches to skip the shell, its update check, or Edge/Chrome app mode |
| `OPENAI_API_KEY`, `OPENAI_IMAGE_MODEL` | `photo-generation` skill | Generate photorealistic images directly. Without them the skill prepares a request file for you to run manually in ChatGPT |

A flag always overrides its `AILOG_*` env var when both are given to `ai-log.mjs` directly. `AILOG_GATE` and `AILOG_GATE_FIRST_TRY` are set by `gate.sh` itself and shouldn't be overridden by hand.

## Troubleshooting

**`bash: command not found` / WSL errors on Windows.** The `.sh` scripts (`init-project.sh`, `agent-team.sh`, `semver-release`'s `bump.sh`/`check-version.sh`) need a real `bash` — Git Bash or a working WSL install. If yours is broken, run the Node scripts directly (`node scripts/ai-log.mjs`, `node scripts/ai-report.mjs`) and use plain `git` from PowerShell, which works natively; ask Claude to run the bash-dependent steps for you and push the result.

**Gate step marked "skip: ... (not configured)".** Expected when your stack doesn't match the auto-detected npm/Deno/pyproject/Cargo conventions. Set the command explicitly in `.agents/gate.conf`.

**Dashboard shows no data / "no data yet".** No execution has run through `scripts/gate.sh` in this repo yet — run it once, or `node scripts/ai-report.mjs` after `node scripts/ai-log.mjs` has appended at least one line.

**Dashboard cost looks wrong or is blank.** `docs/model-prices.json` ships with rounded average list prices for the main models and an `updated` date; they are starting points, not quotes. Check them against each provider's pricing page and edit them in AI Dash (Settings > Model prices). A model that is missing from the file, or named differently from what your usage log records, stays unpriced.

**A tag was pushed before `main` was up to date.** Delete and recreate it: `git push origin :refs/tags/vX.Y.Z && git tag -d vX.Y.Z`, then `git fetch origin && git reset --hard origin/main`, retag, and push.

## Repo layout (this repo itself)

- `template/` — everything copied into new projects. **Edit here**, never in a generated project.
- `init-project.sh` — the bash bootstrap script.
- `cli/` — the Node CLI (`init`/`update`/`adopt`/`doctor`/`mod`); wraps `template/`, doesn't replace it. See [The CLI](#the-cli) and [`cli/README.md`](cli/README.md).
- `mods/ai-dash/` — the optional session mod's own code, loaded by projects as a plugin rather than copied. See [`mods/ai-dash/README.md`](mods/ai-dash/README.md) and [ADR 0003](template/docs/adr/0003-measure-real-session-usage-with-an-optional-claude-code-mod.md).
- `desktop/` — the small native shell behind `node scripts/ai-dash-app.mjs` (Rust, about 0.6 MB). Built and released by `.github/workflows/desktop.yml` on a `desktop-vX.Y.Z` tag; never copied into projects, which download it at run time. See [`desktop/README.md`](desktop/README.md) and [ADR 0005](template/docs/adr/0005-offer-ai-dash-as-a-small-desktop-window-downloaded-on-first-use.md).
- `.claude-plugin/marketplace.json` — publishes `ai-dash` as a plugin any project built on this starter can enable.
- `VERSION` / `CHANGELOG.md` at the repo root — the **starter's own** version, independent of any project it creates (which always starts at `0.0.1`).
