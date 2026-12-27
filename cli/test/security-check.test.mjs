// The deterministic half of the sys-security-check agent: scripts/security-check.mjs, its commit hook,
// the gate step, and the agent's definition. Secrets used here are fake and assembled at run time, so
// this file does not trip the scanner itself.
//
// Run: node --test cli/test/security-check.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { scanLine, commitDir, commitsAll } from '../../template/scripts/security-check.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const SCRIPT = join(ROOT, 'template', 'scripts', 'security-check.mjs');
const GH = 'ghp_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8';
const AWS = 'AKIA' + 'ABCDEFGHIJKLMNOP';
const KEY_BLOCK = '-----' + 'BEGIN RSA PRIVATE KEY-----';

function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'sec-check-'));
  const git = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'ignore' });
  git('init', '-q');
  git('config', 'user.email', 't@example.test');
  git('config', 'user.name', 't');
  writeFileSync(join(dir, 'README.md'), 'x\n');
  git('add', '-A'); git('commit', '-q', '-m', 'init');
  return { dir, git, done: () => rmSync(dir, { recursive: true, force: true }) };
}
const run = (dir, ...args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd: dir, encoding: 'utf8' });
const hook = (dir, command) => spawnSync(process.execPath, [SCRIPT, '--hook'], { cwd: dir, encoding: 'utf8', input: JSON.stringify({ cwd: dir, tool_input: { command } }) });
const markers = (dir) => { const d = join(dir, '.agents', 'state', 'security-checked'); return existsSync(d) ? readdirSync(d) : []; };

test('scanLine finds real-looking secrets and skips placeholders, env reads and ignored lines', () => {
  assert.equal(scanLine(`token = "${GH}"`)[0].rule, 'github-token');
  assert.equal(scanLine(`key: ${AWS}`)[0].rule, 'aws-access-key');
  assert.equal(scanLine(KEY_BLOCK)[0].rule, 'private-key');
  assert.equal(scanLine('const url = "postgres://app:s3cretPass@db.internal:5432/app"')[0].rule, 'credentials-in-url'); // security-check: ignore (fake fixture)
  assert.equal(scanLine('password = "hunter2hunter2"')[0].rule, 'hardcoded-secret'); // security-check: ignore (fake fixture)
  assert.deepEqual(scanLine('password = process.env.DB_PASSWORD'), []);
  assert.deepEqual(scanLine('password = "<your password here>"'), []);
  assert.deepEqual(scanLine('postgres://user:password@localhost/db'), []);
  assert.deepEqual(scanLine(`token = "${GH}" // security-check: ignore`), []);
  assert.ok(scanLine(`x ${GH}`)[0].length > 0 && !JSON.stringify(scanLine(`x ${GH}`)).includes(GH), 'the value is never returned');
});

test('a staged secret fails the scan (exit 1), is reported without its value, and records no marker', () => {
  const { dir, git, done } = repo();
  try {
    writeFileSync(join(dir, 'config.js'), `export const t = "${GH}";\n`);
    git('add', 'config.js');
    const r = run(dir, '--staged');
    assert.equal(r.status, 1);
    assert.match(r.stdout, /\[critical\] config\.js:1 {2}github-token/);
    assert.ok(!r.stdout.includes(GH) && !r.stderr.includes(GH), 'the secret is never printed');
    assert.deepEqual(markers(dir), []);
  } finally { done(); }
});

test('secret-looking files are flagged, but an .env.example is not', () => {
  const { dir, git, done } = repo();
  try {
    writeFileSync(join(dir, '.env.example'), 'API_URL=\n');
    git('add', '.env.example');
    assert.equal(run(dir, '--staged').status, 0);
    writeFileSync(join(dir, '.env'), 'A=1\n');
    git('add', '-f', '.env');
    const r = run(dir, '--staged');
    assert.equal(r.status, 1);
    assert.match(r.stdout, /\.env {2}secret-file/);
  } finally { done(); }
});

test('a clean staged change passes and is recorded for that exact change', () => {
  const { dir, git, done } = repo();
  try {
    writeFileSync(join(dir, 'notes.md'), 'hello\n');
    git('add', 'notes.md');
    assert.equal(run(dir, '--staged').status, 0);
    assert.equal(markers(dir).length, 1);
  } finally { done(); }
});

test('a change to a sensitive path needs the agent: exit 3, no marker, until --approve', () => {
  const { dir, git, done } = repo();
  try {
    mkdirSync(join(dir, 'db', 'migrations'), { recursive: true });
    writeFileSync(join(dir, 'db', 'migrations', '001.sql'), 'create table t(id int);\n');
    git('add', '-A');
    const r = run(dir, '--staged');
    assert.equal(r.status, 3);
    assert.match(r.stdout, /db\/migrations\/001\.sql/);
    assert.deepEqual(markers(dir), []);
    assert.equal(run(dir, '--approve').status, 0);
    assert.equal(markers(dir).length, 1);
  } finally { done(); }
});

test('--approve is refused while a secret is staged', () => {
  const { dir, git, done } = repo();
  try {
    writeFileSync(join(dir, 'a.js'), `k="${AWS}"\n`);
    git('add', 'a.js');
    const r = run(dir, '--approve');
    assert.equal(r.status, 1);
    assert.deepEqual(markers(dir), []);
  } finally { done(); }
});

test('--tracked scans every committed file', () => {
  const { dir, git, done } = repo();
  try {
    writeFileSync(join(dir, 'old.js'), `const k = "${GH}";\n`);
    git('add', '-A'); git('commit', '-q', '-m', 'oops');
    const r = run(dir, '--tracked', '--json');
    assert.equal(r.status, 1);
    const out = JSON.parse(r.stdout);
    assert.equal(out.findings[0].file, 'old.js');
    assert.ok(!r.stdout.includes(GH));
  } finally { done(); }
});

test('commitDir recognises git commit in its usual spellings and ignores everything else', () => {
  assert.equal(commitDir('git commit -m "x"', '/p'), '/p');
  assert.equal(commitDir('git add -A && git commit -m x', '/p'), '/p');
  assert.equal(commitDir('git -c user.name=a commit --amend', '/p'), '/p');
  assert.match(commitDir('git -C sub commit -m x', '/p'), /sub$/);
  assert.equal(commitDir('git status', '/p'), null);
  assert.equal(commitDir('git log --oneline', '/p'), null);
  assert.equal(commitDir('echo "git committed"', '/p'), null);
});

test('the PreToolUse hook blocks a commit with a secret (exit 2), lets clean and non-commit calls through', () => {
  const { dir, git, done } = repo();
  try {
    assert.equal(hook(dir, 'git status').status, 0, 'not a commit');
    writeFileSync(join(dir, 'ok.md'), 'fine\n');
    git('add', 'ok.md');
    assert.equal(hook(dir, 'git commit -m "docs: x"').status, 0, 'clean');
    assert.equal(markers(dir).length, 1);
    writeFileSync(join(dir, 'bad.js'), `const k = "${GH}";\n`);
    git('add', 'bad.js');
    const r = hook(dir, 'git commit -m "feat: y"');
    assert.equal(r.status, 2);
    assert.match(r.stderr, /Blocked/);
    assert.ok(!r.stderr.includes(GH));
  } finally { done(); }
});

test('the hook holds a sensitive-path commit until it is approved', () => {
  const { dir, git, done } = repo();
  try {
    mkdirSync(join(dir, '.github', 'workflows'), { recursive: true });
    writeFileSync(join(dir, '.github', 'workflows', 'ci.yml'), 'name: ci\n');
    git('add', '-A');
    const blocked = hook(dir, 'git commit -m "ci: add"');
    assert.equal(blocked.status, 2);
    assert.match(blocked.stderr, /sys-security-check/);
    assert.equal(run(dir, '--approve').status, 0);
    assert.equal(hook(dir, 'git commit -m "ci: add"').status, 0);
  } finally { done(); }
});

test('the template wires it in: hook, gate step, roster agent and its pointer', () => {
  const tpl = join(ROOT, 'template');
  const settings = JSON.parse(readFileSync(join(tpl, '.claude', 'settings.json'), 'utf8'));
  const bash = settings.hooks.PreToolUse.find((g) => g.matcher === 'Bash');
  assert.ok(bash.hooks.some((h) => h.command.includes('security-check.mjs --hook')));
  assert.match(readFileSync(join(tpl, 'scripts', 'gate.sh'), 'utf8'), /security-check\.mjs --staged/);
  const agent = readFileSync(join(tpl, 'docs', 'agents', 'sys-security-check.md'), 'utf8');
  assert.match(agent, /^Name : sys-security-check$/m);
  assert.match(agent, /^Owns : security\/\*\*$/m);
  assert.match(agent, /^Status : ON$/m);
  for (const must of ['SECURITY_LOG_', 'SECURITY_ROADMAP.md', 'Impacto na infraestrutura', 'Impacto na operação', 'Approve : Yes or No', 'P0', 'Never write the secret']) {
    assert.ok(agent.includes(must), `the agent definition covers: ${must}`);
  }
  assert.match(readFileSync(join(tpl, '.claude', 'agents', 'sys-security-check.md'), 'utf8'), /^name: sys-security-check$/m);
  assert.match(readFileSync(join(tpl, 'security', 'SECURITY_ROADMAP.md'), 'utf8'), /- \[ \] SEC-001/);
});

test('a new project gets the agent and passes the agent-team check', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sec-init-'));
  try {
    const target = join(dir, 'proj');
    const init = spawnSync(process.execPath, [join(ROOT, 'cli', 'bin.js'), 'init', target, '--source', ROOT, '--no-prompt'], { encoding: 'utf8' });
    assert.equal(init.status, 0, init.stderr);
    assert.ok(existsSync(join(target, 'docs', 'agents', 'sys-security-check.md')));
    assert.ok(existsSync(join(target, 'security', 'SECURITY_ROADMAP.md')));
    const r = spawnSync('bash', ['scripts/agent-team.sh', 'check'], { cwd: target, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('commitsAll spots -a, --all and short-flag groups, and nothing else', () => {
  for (const c of ['git commit -a -m "x"', 'git commit -am "x"', 'git commit --all -m x', 'git -C sub commit -sam "x"', 'cd x && git commit -a']) assert.equal(commitsAll(c), true, c);
  for (const c of ['git commit -m "fix -a flag"', 'git commit -m x', 'git commit --amend -m x', 'git status -a', 'git commit -m "x" && ls -a']) assert.equal(commitsAll(c), false, c);
});

test('git commit -a is scanned too: a secret that is modified but not staged blocks the commit', () => {
  const { dir, git, done } = repo();
  try {
    writeFileSync(join(dir, 'config.js'), 'export const t = 1;\n');
    git('add', '-A'); git('commit', '-q', '-m', 'add config');
    writeFileSync(join(dir, 'config.js'), `export const t = "${GH}";\n`); // modified, never staged
    assert.equal(hook(dir, 'git commit -m "feat: y"').status, 0, 'without -a nothing is staged, so nothing is committed');
    const r = hook(dir, 'git commit -am "feat: y"');
    assert.equal(r.status, 2);
    assert.match(r.stderr, /config\.js:1 {2}github-token/);
    assert.ok(!r.stderr.includes(GH), 'the secret is never printed');
  } finally { done(); }
});

test('the gate scans every tracked file in CI, where nothing is staged', () => {
  const gate = readFileSync(join(ROOT, 'template', 'scripts', 'gate.sh'), 'utf8');
  assert.match(gate, /CI-\}.*\n[^\n]*\n[^\n]*\n[^\n]*security-check\.mjs --tracked/s);
  const { dir, git, done } = repo();
  try {
    writeFileSync(join(dir, 'config.js'), `export const t = "${GH}";\n`);
    git('add', '-A'); git('commit', '-q', '-m', 'oops');
    assert.equal(run(dir, '--staged').status, 0, 'the staged scan sees an empty change');
    assert.equal(run(dir, '--tracked').status, 1, 'the tracked scan finds it');
  } finally { done(); }
});

test('the template workflow limits the token and pins every action to a commit', () => {
  const wf = readFileSync(join(ROOT, 'template', '.github', 'workflows', 'gate.yml'), 'utf8');
  assert.match(wf, /^permissions:\n  contents: read$/m);
  const uses = [...wf.matchAll(/^\s*- uses: (\S+)/gm)].map((m) => m[1]);
  assert.ok(uses.length > 0);
  for (const u of uses) assert.match(u, /@[0-9a-f]{40}$/, `${u} must be pinned to a full commit sha`);
});
