#!/usr/bin/env node
// The hand-off between the CI/CD agent and the test agent (`tst-qa-guard`).
//
// Before a pipeline runs (a push, a PR, a release tag) the CI/CD agent asks the test agent to look at the
// commit; the test agent checks it, fixes what it is allowed to fix, and clears or blocks it. A clearance
// belongs to ONE commit: change HEAD and it no longer counts.
//
//   node scripts/qa-gate.mjs request [--by <agent>] [--note "<why>"]      CI/CD agent: ask for the review of HEAD
//   node scripts/qa-gate.mjs check [--json]                              test agent: deterministic pre-CI checks
//   node scripts/qa-gate.mjs verdict --status cleared|fixes-pending|blocked [--note "<text>"] [--pr <n>]
//   node scripts/qa-gate.mjs status                                      CI/CD agent: may it run the pipeline?
//
// `status` exit codes: 0 cleared for this exact commit; 2 nothing asked / a stale verdict; 3 blocked
// (the Administrator decides); 4 fixes pending (a PR is open; ask again after it merges);
// 5 too many rounds (the Administrator decides, no more automatic fixing).
//
// `check` looks at the CI workflow files (.github/workflows/*.yml) for permissions that are too wide, a
// script-injection pattern, `pull_request_target` and unpinned actions, and runs the tracked-file secret scan
// (scripts/security-check.mjs --tracked). It never prints a secret's value. The tests and the gate are run by
// the agent itself (`bash scripts/gate.sh`). State lives in <repo-root>/.agents/qa/ (local, git-ignored, shared
// by every worktree). Zero dependencies.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const MAX_ROUNDS = 3;

const git = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const stamp = (d = new Date()) => {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};

/** Repo root shared by every worktree (the parent of the git common dir), like the execution log. */
export function repoRoot(cwd = process.cwd()) {
  try { return dirname(git(['rev-parse', '--path-format=absolute', '--git-common-dir'], cwd)); } catch { return cwd; }
}
const qaDir = (cwd) => join(repoRoot(cwd), '.agents', 'qa');
const read = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
const write = (f, o) => { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, JSON.stringify(o, null, 2) + '\n'); };

// ---- workflow lint -------------------------------------------------------------------------------------------
const INJECTABLE = /\$\{\{\s*github\.(?:head_ref|event\.(?:issue|pull_request|comment|review|review_comment|head_commit|commits|pages|discussion)\b[^}]*)/;

/**
 * Line-based checks of one workflow file. Returns findings `{ id, severity, line, route, what }`.
 * `route` says who fixes it: the agent that owns CI, since the test agent never edits CI itself.
 */
export function lintWorkflow(text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const out = [];
  const add = (id, severity, line, what) => out.push({ id, severity, line, route: 'cicd', what });
  if (!lines.some((l) => /^\s*permissions\s*:/.test(l))) add('workflow-no-permissions', 'P2', 1, 'no permissions: block, so the job token gets the repository default. Add `permissions: contents: read` and widen per job only where needed');
  let runIndent = -1;
  lines.forEach((l, i) => {
    const n = i + 1;
    if (/^\s*#/.test(l)) return;
    if (/^\s*pull_request_target\s*:?/.test(l) || /\bpull_request_target\b/.test(l)) add('workflow-pull-request-target', 'P1', n, '`pull_request_target` runs with secrets on code from a fork. Do not check out or run the PR head in that job');
    const uses = /^\s*(?:-\s*)?uses\s*:\s*([^\s#]+)/.exec(l);
    if (uses && !uses[1].startsWith('./') && !uses[1].startsWith('docker://') && !/@[0-9a-f]{40}$/.test(uses[1])) add('workflow-unpinned-action', 'P3', n, `\`${uses[1]}\` is pinned to a tag or branch, not a commit sha`);
    const indent = l.search(/\S/);
    if (runIndent >= 0 && indent > runIndent) { if (INJECTABLE.test(l)) add('workflow-script-injection', 'P1', n, 'untrusted GitHub context is interpolated into a shell script. Pass it through an `env:` variable instead'); return; }
    runIndent = -1;
    const run = /^(\s*)(?:-\s*)?run\s*:\s*(.*)$/.exec(l);
    if (run) {
      if (/^[|>][+-]?\d*$/.test(run[2].trim())) runIndent = run[1].length + (l.includes('- ') ? 2 : 0);
      else if (INJECTABLE.test(run[2])) add('workflow-script-injection', 'P1', n, 'untrusted GitHub context is interpolated into a shell script. Pass it through an `env:` variable instead');
    }
  });
  return out;
}

export function checkRepo(cwd = process.cwd()) {
  const findings = [];
  const wfDir = join(cwd, '.github', 'workflows');
  if (existsSync(wfDir)) {
    for (const f of readdirSync(wfDir).filter((x) => /\.ya?ml$/.test(x)).sort()) {
      for (const x of lintWorkflow(readFileSync(join(wfDir, f), 'utf8'))) findings.push({ ...x, file: `.github/workflows/${f}` });
    }
  }
  const sc = join(cwd, 'scripts', 'security-check.mjs');
  if (existsSync(sc)) {
    const r = spawnSync(process.execPath, [sc, '--tracked'], { cwd, encoding: 'utf8' });
    // Exit 1 means exposed secrets: P0, never auto-fixed (the secret must be treated as compromised first).
    if (r.status === 1) findings.push({ id: 'exposed-secret', severity: 'P0', file: '(see security-check output)', line: 0, route: 'administrator', what: 'exposed secret found by scripts/security-check.mjs --tracked. Stop and tell the Administrator; do not fix it here', detail: r.stdout.trim().slice(0, 4000) });
  }
  const rank = { P0: 0, P1: 1, P2: 2, P3: 3 };
  return findings.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

// ---- hand-off state ------------------------------------------------------------------------------------------
const head = (cwd) => { try { return git(['rev-parse', 'HEAD'], cwd); } catch { return null; } };
const branch = (cwd) => { try { return git(['rev-parse', '--abbrev-ref', 'HEAD'], cwd); } catch { return 'unknown'; } };

export function requestReview(cwd, { by = 'unknown', note = '' } = {}) {
  const sha = head(cwd);
  if (!sha) throw new Error('not inside a git repository with a commit');
  const f = join(qaDir(cwd), 'request.json');
  const prev = read(f);
  const prevVerdict = read(join(qaDir(cwd), 'verdict.json'));
  const sameLine = prev && prev.branch === branch(cwd) && prevVerdict && prevVerdict.status === 'fixes-pending';
  const round = sameLine ? prev.round + 1 : 1;
  const req = { sha, branch: branch(cwd), by, note, ts: stamp(), round, status: round > MAX_ROUNDS ? 'escalate' : 'requested' };
  write(f, req);
  return req;
}

export function writeVerdict(cwd, { status, note = '', pr = '' }) {
  if (!['cleared', 'fixes-pending', 'blocked'].includes(status)) throw new Error('--status must be cleared, fixes-pending or blocked');
  const req = read(join(qaDir(cwd), 'request.json'));
  if (!req) throw new Error('no review was requested: the CI/CD agent runs `request` first');
  const v = { sha: req.sha, status, note, pr, round: req.round, ts: stamp(), by: 'tst-qa-guard' };
  write(join(qaDir(cwd), 'verdict.json'), v);
  return v;
}

/** Exit code for the CI/CD agent: may the pipeline run on the current HEAD? */
export function pipelineStatus(cwd) {
  const req = read(join(qaDir(cwd), 'request.json'));
  const v = read(join(qaDir(cwd), 'verdict.json'));
  const sha = head(cwd);
  if (req && req.status === 'escalate') return { code: 5, text: `escalated after ${MAX_ROUNDS} fix rounds: the Administrator decides` };
  if (!req || !v || v.sha !== sha) return { code: 2, text: 'no clearance for this commit: request a review from tst-qa-guard first' };
  if (v.status === 'cleared') return { code: 0, text: `cleared (${v.ts}). The pipeline may run` };
  if (v.status === 'fixes-pending') return { code: 4, text: `fixes pending${v.pr ? ` in PR ${v.pr}` : ''}: ask again once it is merged` };
  return { code: 3, text: `blocked: ${v.note || 'see the report'}. The Administrator decides` };
}

// ---- CLI -----------------------------------------------------------------------------------------------------
function flags(argv) {
  const f = { rest: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') f.json = true;
    else if (['--by', '--note', '--status', '--pr'].includes(a)) f[a.slice(2)] = argv[++i] ?? '';
    else f.rest.push(a);
  }
  return f;
}

function main(argv) {
  const [cmd, ...rest] = argv;
  const f = flags(rest);
  const cwd = process.cwd();
  try {
    if (cmd === 'request') { const r = requestReview(cwd, { by: f.by, note: f.note }); console.log(`qa-gate: review requested for ${r.sha.slice(0, 12)} on ${r.branch} (round ${r.round}${r.status === 'escalate' ? ', escalated' : ''})`); return r.status === 'escalate' ? 5 : 0; }
    if (cmd === 'verdict') { const v = writeVerdict(cwd, { status: f.status, note: f.note, pr: f.pr }); console.log(`qa-gate: ${v.status} for ${v.sha.slice(0, 12)}`); return 0; }
    if (cmd === 'status') { const s = pipelineStatus(cwd); console.log(`qa-gate: ${s.text}`); return s.code; }
    if (cmd === 'check') {
      const findings = checkRepo(cwd);
      if (f.json) console.log(JSON.stringify({ findings }, null, 2));
      else if (!findings.length) console.log('qa-gate: no pre-CI findings');
      else for (const x of findings) console.log(`${x.severity} ${x.id} ${x.file}:${x.line} -> ${x.route}: ${x.what}`);
      return findings.some((x) => x.severity === 'P0') ? 1 : 0;
    }
  } catch (e) { console.error(`qa-gate: ${e.message}`); return 1; }
  console.log('Usage: node scripts/qa-gate.mjs request|check|verdict|status  (see the header of this file)');
  return cmd ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exit(main(process.argv.slice(2)));
