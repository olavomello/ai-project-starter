// The hand-off between the CI/CD agent and tst-qa-guard: scripts/qa-gate.mjs (workflow lint, the per-commit
// clearance, the round limit), the agent's definition and its vendored skill. Secrets used here are fake and
// assembled at run time, so this file does not trip the scanner itself.
//
// Run: node --test cli/test/qa-gate.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { lintWorkflow, MAX_ROUNDS } from '../../template/scripts/qa-gate.mjs';
import { listSkills } from '../../template/scripts/skills.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const TEMPLATE = join(ROOT, 'template');
const SCRIPT = join(TEMPLATE, 'scripts', 'qa-gate.mjs');
const ids = (text) => lintWorkflow(text).map((f) => f.id);

const CLEAN = `name: ci
on: [pull_request]
permissions:
  contents: read
jobs:
  t:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@${'a'.repeat(40)}
      - run: echo hello
`;

test('lintWorkflow: a hardened workflow has no findings', () => {
  assert.deepEqual(ids(CLEAN), []);
});

test('lintWorkflow: missing permissions and unpinned actions are reported, with the right priority', () => {
  const f = lintWorkflow('on: push\njobs:\n  t:\n    steps:\n      - uses: actions/checkout@v4\n');
  assert.deepEqual(f.map((x) => [x.id, x.severity, x.route]), [['workflow-no-permissions', 'P2', 'cicd'], ['workflow-unpinned-action', 'P3', 'cicd']]);
  assert.equal(f[1].line, 5);
});

test('lintWorkflow: pull_request_target is flagged, a commented-out one is not', () => {
  assert.ok(ids(CLEAN.replace('[pull_request]', '[pull_request_target]')).includes('workflow-pull-request-target'));
  assert.ok(!ids(CLEAN.replace('on: [pull_request]', '# on: pull_request_target\non: [pull_request]')).includes('workflow-pull-request-target'));
});

test('lintWorkflow: untrusted context in a run script is injection, in env or with it is not', () => {
  const inline = CLEAN.replace('echo hello', 'echo ${{ github.event.pull_request.title }}');
  assert.ok(ids(inline).includes('workflow-script-injection'));
  const block = CLEAN.replace('      - run: echo hello\n', '      - run: |\n          echo start\n          echo "${{ github.head_ref }}"\n');
  assert.ok(ids(block).includes('workflow-script-injection'));
  const safe = CLEAN.replace('      - run: echo hello\n', '      - run: echo "$TITLE"\n        env:\n          TITLE: ${{ github.event.pull_request.title }}\n');
  assert.ok(!ids(safe).includes('workflow-script-injection'));
  const safeBlock = CLEAN.replace('      - run: echo hello\n', '      - run: |\n          echo "$T"\n        env:\n          T: ${{ github.head_ref }}\n');
  assert.ok(!ids(safeBlock).includes('workflow-script-injection'));
});

test('the workflow the template ships passes the pre-CI check with no P0-P2 findings', () => {
  const f = lintWorkflow(readFileSync(join(TEMPLATE, '.github', 'workflows', 'gate.yml'), 'utf8'));
  assert.deepEqual(f.filter((x) => x.severity !== 'P3'), []);
});

function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'qa-gate-'));
  const git = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'ignore' });
  git('init', '-q', '-b', 'main'); git('config', 'user.email', 't@example.test'); git('config', 'user.name', 't');
  writeFileSync(join(dir, 'a.txt'), '1\n'); git('add', '-A'); git('commit', '-q', '-m', 'init');
  const qa = (...a) => spawnSync(process.execPath, [SCRIPT, ...a], { cwd: dir, encoding: 'utf8' });
  const commit = (n) => { writeFileSync(join(dir, 'a.txt'), `${n}\n`); git('commit', '-q', '-am', `c${n}`); };
  return { dir, qa, commit, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test('status: nothing asked, then cleared for this commit, then stale after a new commit', () => {
  const r = repo();
  try {
    assert.equal(r.qa('status').status, 2);
    assert.equal(r.qa('verdict', '--status', 'cleared').status, 1, 'no verdict without a request');
    assert.equal(r.qa('request', '--by', 'ops-cicd-pipeline').status, 0);
    assert.equal(r.qa('status').status, 2, 'requested but not answered');
    assert.equal(r.qa('verdict', '--status', 'cleared').status, 0);
    assert.equal(r.qa('status').status, 0);
    r.commit(2);
    assert.equal(r.qa('status').status, 2, 'a clearance is bound to one commit');
    assert.ok(existsSync(join(r.dir, '.agents', 'qa', 'request.json')));
  } finally { r.done(); }
});

test('status: blocked and fixes-pending have their own exit codes, and a bad status is refused', () => {
  const r = repo();
  try {
    r.qa('request');
    assert.equal(r.qa('verdict', '--status', 'nonsense').status, 1);
    r.qa('verdict', '--status', 'blocked', '--note', 'needs the Administrator');
    const blocked = r.qa('status');
    assert.equal(blocked.status, 3);
    assert.match(blocked.stdout, /needs the Administrator/);
    r.qa('verdict', '--status', 'fixes-pending', '--pr', '12');
    const pending = r.qa('status');
    assert.equal(pending.status, 4);
    assert.match(pending.stdout, /PR 12/);
  } finally { r.done(); }
});

test('rounds: after the limit a request escalates and nothing more is cleared', () => {
  const r = repo();
  try {
    for (let i = 1; i <= MAX_ROUNDS; i++) {
      assert.equal(r.qa('request').status, 0, `round ${i}`);
      r.qa('verdict', '--status', 'fixes-pending');
    }
    const over = r.qa('request');
    assert.equal(over.status, 5);
    assert.equal(r.qa('status').status, 5);
  } finally { r.done(); }
});

test('check: reports workflow findings and treats an exposed secret as P0 without printing it', () => {
  const r = repo();
  try {
    mkdirSync(join(r.dir, '.github', 'workflows'), { recursive: true });
    mkdirSync(join(r.dir, 'scripts'), { recursive: true });
    writeFileSync(join(r.dir, '.github', 'workflows', 'ci.yml'), 'on: push\njobs:\n  t:\n    steps:\n      - uses: actions/checkout@v4\n');
    const clean = r.qa('check');
    assert.equal(clean.status, 0);
    assert.match(clean.stdout, /workflow-no-permissions/);
    // Wire the real secret scanner in, then add a (fake) secret to a tracked file.
    execFileSync('cp', [join(TEMPLATE, 'scripts', 'security-check.mjs'), join(r.dir, 'scripts', 'security-check.mjs')]);
    const token = 'ghp_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8';
    writeFileSync(join(r.dir, 'cfg.txt'), `token=${token}\n`);
    execFileSync('git', ['add', '-A'], { cwd: r.dir });
    execFileSync('git', ['commit', '-q', '-m', 'x'], { cwd: r.dir, stdio: 'ignore' });
    const bad = r.qa('check', '--json');
    assert.equal(bad.status, 1);
    assert.ok(JSON.parse(bad.stdout).findings.some((f) => f.id === 'exposed-secret' && f.severity === 'P0' && f.route === 'administrator'));
    assert.ok(!bad.stdout.includes(token), 'the secret value is never printed');
  } finally { r.done(); }
});

test('tst-qa-guard: valid roster file, subagent pointer, and the rules that bound its autonomy', () => {
  const text = readFileSync(join(TEMPLATE, 'docs', 'agents', 'tst-qa-guard.md'), 'utf8');
  for (const h of ['## CONFIGS', '## SCOPE AND RULES']) assert.ok(text.includes(h));
  assert.match(text, /^Status : ON$/m);
  assert.match(text, /^Name : tst-qa-guard$/m);
  assert.match(text, /\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/);
  for (const must of ['never merge your own PR', 'never change credits', 'qa-gate.mjs request', 'three rounds', 'exposed secrets (P0)']) assert.ok(text.toLowerCase().includes(must.toLowerCase()), must);
  const mirror = readFileSync(join(TEMPLATE, '.claude', 'agents', 'tst-qa-guard.md'), 'utf8');
  assert.match(mirror, /^name: tst-qa-guard$/m);
  const sync = spawnSync(process.execPath, [join(TEMPLATE, 'scripts', 'agents-sync.mjs'), '--check', '--dir', TEMPLATE], { encoding: 'utf8' });
  assert.equal(sync.status, 0, sync.stdout + sync.stderr);
});

test('webapp-testing is vendored unmodified, with its license and source, and passes the skills check', () => {
  const dir = join(TEMPLATE, '.claude', 'skills', 'webapp-testing');
  for (const f of ['SKILL.md', 'LICENSE.txt', 'SOURCE.md', 'scripts/with_server.py']) assert.ok(existsSync(join(dir, f)), f);
  assert.match(readFileSync(join(dir, 'LICENSE.txt'), 'utf8'), /Apache License\s+Version 2\.0/);
  assert.match(readFileSync(join(dir, 'SOURCE.md'), 'utf8'), /github\.com\/anthropics\/skills/);
  const s = listSkills(TEMPLATE).find((x) => x.name === 'webapp-testing');
  assert.deepEqual(s.errors, []);
  assert.deepEqual(s.warnings, [], 'style warnings are skipped for an upstream copy');
});
