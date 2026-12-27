#!/usr/bin/env node
// Deterministic first pass of the security check: finds exposed secrets and flags security-sensitive
// paths in what is about to be committed (or, on request, in every tracked file). It is the part of
// `sys-security-check` that needs no judgement, so it runs on every commit without an agent.
//
// Usage:
//   node scripts/security-check.mjs [--staged] [--json]   scan the staged change; on a clean result, record it
//                                                         so the commit hook lets this exact change through
//   node scripts/security-check.mjs --tracked [--json]    scan every tracked text file (full scan, no marker)
//   node scripts/security-check.mjs --approve             after the agent reviewed a staged change that touches
//                                                         sensitive paths: record it as checked (refused if secrets)
//   node scripts/security-check.mjs --hook                PreToolUse hook (Bash): reads the tool call from stdin and,
//                                                         for `git commit`, blocks it (exit 2) unless the staged change is clean
//
// Exit: 0 clean (or approved), 1 secrets found, 3 clean but touches sensitive paths (needs the agent's review),
//       2 only from --hook, to block the tool call.
//
// A secret's value is never printed, logged or written anywhere: findings carry the file, line, rule and
// length only. A line that carries `security-check: ignore` is skipped (use it for test fixtures and docs).
// Zero dependencies.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const IGNORE = 'security-check: ignore';
const MAX_FILE_BYTES = 1024 * 1024;

// Rules are assembled from pieces so this file never contains a literal that matches its own rules.
const BEGIN = '-----' + 'BEGIN';
export const RULES = [
  { id: 'private-key', severity: 'critical', re: new RegExp(BEGIN + ' (?:[A-Z]+ )*PRIVATE KEY') },
  { id: 'aws-access-key', severity: 'critical', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { id: 'github-token', severity: 'critical', re: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,})\b/ },
  { id: 'slack-token', severity: 'critical', re: /\bxox[abprs]-[A-Za-z0-9-]{10,}/ },
  { id: 'stripe-live-key', severity: 'critical', re: /\b[sr]k_live_[A-Za-z0-9]{16,}/ },
  { id: 'anthropic-key', severity: 'critical', re: /\bsk-ant-[A-Za-z0-9_-]{20,}/ },
  { id: 'openai-key', severity: 'critical', re: /\bsk-(?:proj-[A-Za-z0-9_-]{20,}|[A-Za-z0-9]{48})\b/ },
  { id: 'google-api-key', severity: 'critical', re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { id: 'jwt', severity: 'high', re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/ },
  { id: 'credentials-in-url', severity: 'critical', re: /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@'"]+:[^\s/@'"]{3,}@[^\s/'"]+/i, placeholderOk: true },
  { id: 'hardcoded-secret', severity: 'high', re: /\b(?:password|passwd|pwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token|private[_-]?key)\b["']?\s*[:=]\s*["'][^"'\s]{8,}["']/i, placeholderOk: true },
];

const PLACEHOLDER = /(\$\{|\{\{|<[^>]*>|process\.env|import\.meta\.env|os\.environ|getenv|your[_-]|example|changeme|change-me|placeholder|dummy|sample|redacted|xxxx|\*{3,}|\.{3,}|user:pass|username:password|:password@|:pass@|^\w+$)/i;

// File names that must not be committed at all (an .env.example is fine).
const SECRET_FILES = /(^|\/)(\.env(\.(?!example$|sample$|template$)[^/]+)?|id_rsa|id_dsa|id_ecdsa|id_ed25519|[^/]+\.(pem|key|p12|pfx|keystore|jks)|credentials\.json|service-account[^/]*\.json|\.npmrc|\.pypirc|\.netrc)$/i;

// Paths where a change deserves the agent's eyes before it lands (the list AGENT_TEAM.md calls sensitive, plus access-control code).
const SENSITIVE = /(^|\/)(package\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|requirements[^/]*\.txt|pyproject\.toml|poetry\.lock|Cargo\.(toml|lock)|Gemfile[^/]*|go\.(mod|sum)|Dockerfile[^/]*|docker-compose[^/]*)$|^\.github\/|(^|\/)(infra|deploy|terraform|helm|k8s|migrations?|schema|auth|security|payments?|billing|middleware)(\/|s\/)|(^|\/)[^/]*(auth|payment|billing|webhook|upload|crypto|session|permission)[^/]*\.(js|mjs|cjs|ts|tsx|jsx|py|rb|go|rs|java|php|sql)$|\.sql$|^\.claude\/(settings\.json|hooks\/)/i;

const git = (args, opts = {}) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 256 * 1024 * 1024, ...opts });

const root = (cwd) => { try { return git(['-C', cwd, 'rev-parse', '--show-toplevel']).trim(); } catch { return null; } };

/** Findings for one line of text. Never includes the matched value. */
export function scanLine(line) {
  if (line.includes(IGNORE)) return [];
  const out = [];
  for (const rule of RULES) {
    const m = rule.re.exec(line);
    if (!m) continue;
    if (rule.placeholderOk && PLACEHOLDER.test(m[0].replace(/^[^:=]*[:=]\s*/, ''))) continue;
    out.push({ rule: rule.id, severity: rule.severity, length: m[0].length });
  }
  return out;
}

/** Scans a unified `git diff -U0` and returns findings on the added lines. */
export function scanDiff(diff) {
  const findings = [];
  let file = '';
  let line = 0;
  for (const l of diff.split('\n')) {
    if (l.startsWith('+++ ')) { file = l.slice(4).replace(/^b\//, ''); continue; }
    const h = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(l);
    if (h) { line = Number(h[1]); continue; }
    if (l.startsWith('+') && !l.startsWith('+++')) {
      for (const f of scanLine(l.slice(1))) findings.push({ file, line, ...f });
      line++;
    }
  }
  return findings;
}

function scanTracked(dir) {
  const findings = [];
  for (const file of git(['-C', dir, 'ls-files', '-z']).split('\0').filter(Boolean)) {
    if (/\.(png|jpe?g|gif|ico|woff2?|ttf|zip|gz|exe|dll|pdf|rgba|lock)$/i.test(file) || /(^|\/)package-lock\.json$/.test(file)) continue;
    const path = join(dir, file);
    let text;
    try { if (!statSync(path).isFile() || statSync(path).size > MAX_FILE_BYTES) continue; text = readFileSync(path, 'utf8'); } catch { continue; }
    if (text.includes('\0')) continue;
    text.split('\n').forEach((l, i) => { for (const f of scanLine(l)) findings.push({ file, line: i + 1, ...f }); });
  }
  return findings;
}

const stagedFiles = (dir) => git(['-C', dir, 'diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z']).split('\0').filter(Boolean);

/** The whole staged check: secrets in added lines, secret-looking files, sensitive paths. */
export function checkStaged(dir) {
  const findings = scanDiff(git(['-C', dir, 'diff', '--cached', '-U0', '--no-color', '--diff-filter=ACMR']));
  const files = stagedFiles(dir);
  for (const f of files) if (SECRET_FILES.test(f)) findings.push({ file: f, line: 0, rule: 'secret-file', severity: 'critical', length: 0 });
  const sensitive = files.filter((f) => SENSITIVE.test(f) && !f.startsWith('security/'));
  return { findings, sensitive, files };
}

/** What `git commit -a` would commit: every tracked file that differs from HEAD, staged or not. */
export function checkWorktree(dir) {
  const files = git(['-C', dir, 'diff', 'HEAD', '--name-only', '--diff-filter=ACMR', '-z']).split('\0').filter(Boolean);
  const findings = scanDiff(git(['-C', dir, 'diff', 'HEAD', '-U0', '--no-color', '--diff-filter=ACMR']));
  for (const f of files) if (SECRET_FILES.test(f)) findings.push({ file: f, line: 0, rule: 'secret-file', severity: 'critical', length: 0 });
  const sensitive = files.filter((f) => SENSITIVE.test(f) && !f.startsWith('security/'));
  return { findings, sensitive, files };
}

/** True when the commit stages tracked changes itself: `-a`, `--all`, or a short-flag group such as `-am`. */
export function commitsAll(command) {
  const m = /\bgit\b[^;&|]*?\bcommit\b([^;&|]*)/.exec(command || '');
  if (!m) return false;
  return /(?:^|\s)(?:--all\b|-[A-Za-z]*a[A-Za-z]*(?=\s|$))/.test(m[1].replace(/(["']).*?\1/g, ' '));
}

const markerDir = (dir) => {
  const common = git(['-C', dir, 'rev-parse', '--path-format=absolute', '--git-common-dir']).trim();
  return join(dirname(common), '.agents', 'state', 'security-checked');
};
const treeOf = (dir) => git(['-C', dir, 'write-tree']).trim();

function mark(dir) {
  const d = markerDir(dir);
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, treeOf(dir)), new Date().toISOString() + '\n');
}
function isMarked(dir) {
  try { return existsSync(join(markerDir(dir), treeOf(dir))); } catch { return false; }
}

function report(findings, sensitive, json) {
  if (json) return JSON.stringify({ findings, sensitive }, null, 2);
  const lines = [];
  if (findings.length) {
    lines.push('SECURITY: possible exposed secrets (values are never printed):');
    for (const f of findings) lines.push(`  [${f.severity}] ${f.file}${f.line ? `:${f.line}` : ''}  ${f.rule}${f.length ? ` (${f.length} chars)` : ''}`);
    lines.push('Treat anything real as compromised: remove it from the change, rotate it, then tell the Administrator (docs/guides/security.md).');
  }
  if (sensitive.length) {
    lines.push('Security-sensitive paths in this change (the sys-security-check agent reviews them before the commit):');
    for (const f of sensitive) lines.push(`  ${f}`);
  }
  return lines.join('\n');
}

/** Pulls the directory a `git ... commit` command runs in, or null when the command is not a commit. */
export function commitDir(command, cwd) {
  const m = /(?:^|[;&|(]\s*|\s)git((?:\s+-[cC]\s+\S+|\s+--[\w-]+(?:=\S+)?)*)\s+commit\b/.exec(command || '');
  if (!m) return null;
  const c = /\s-C\s+("[^"]+"|'[^']+'|\S+)/.exec(m[1]);
  return c ? join(cwd, c[1].replace(/^["']|["']$/g, '')) : cwd;
}

function runHook() {
  let input = {};
  try { input = JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch { return 0; }
  const cwd = input.cwd || process.cwd();
  const dir = commitDir(input.tool_input?.command, cwd);
  if (!dir) return 0;
  const top = root(dir);
  if (!top) return 0;
  let result;
  try { result = checkStaged(top); } catch { return 0; } // never block a commit because the check itself broke
  if (commitsAll(input.tool_input?.command)) {
    // `git commit -a` commits changes that are not staged yet, so the staged scan alone would miss them.
    let wt = null;
    try { wt = checkWorktree(top); } catch { /* no HEAD yet (first commit): the staged scan above covers it */ }
    if (wt) {
      if (wt.findings.length) { console.error(`Blocked: ${report(wt.findings, wt.sensitive, false)}`); return 2; }
      if (wt.sensitive.length && !isMarked(top)) {
        console.error(`Blocked until reviewed.\n${report([], wt.sensitive, false)}\nThis commit uses -a, so what gets committed is not what was reviewed. Stage the files with git add, ask @agent-sys-security-check to review the staged change, then commit without -a.`);
        return 2;
      }
    }
  }
  if (!result.files.length && !result.findings.length) return 0;
  if (result.findings.length) {
    console.error(`Blocked: ${report(result.findings, result.sensitive, false)}`);
    return 2;
  }
  if (result.sensitive.length && !isMarked(top)) {
    console.error(`Blocked until reviewed.\n${report([], result.sensitive, false)}\nAsk @agent-sys-security-check to review the staged change; once it finds nothing blocking it runs \`node scripts/security-check.mjs --approve\`, then commit again.`);
    return 2;
  }
  try { mark(top); } catch { /* the marker is a convenience, not a gate */ }
  return 0;
}

function main(argv) {
  const json = argv.includes('--json');
  if (argv.includes('--hook')) return runHook();
  const dir = root(process.cwd());
  if (!dir) { console.error('security-check: not inside a git repository'); return 1; }

  if (argv.includes('--tracked')) {
    const findings = scanTracked(dir);
    const out = report(findings, [], json);
    if (out) console.log(out); else console.log('security-check: no exposed secrets found in tracked files');
    return findings.length ? 1 : 0;
  }

  const { findings, sensitive } = checkStaged(dir);
  if (argv.includes('--approve')) {
    if (findings.length) { console.error(report(findings, sensitive, json)); console.error('security-check: refused, secrets are present'); return 1; }
    mark(dir);
    console.log('security-check: staged change recorded as reviewed');
    return 0;
  }
  const out = report(findings, sensitive, json);
  if (out) console.log(out); else console.log('security-check: staged change is clean');
  if (findings.length) return 1;
  if (sensitive.length) return 3;
  mark(dir);
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exit(main(process.argv.slice(2)));
