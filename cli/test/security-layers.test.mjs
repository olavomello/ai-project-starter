// The optional security layers: inert in the template, applied only when asked, adapted to the stack.
//
// Run: node --test cli/test/security-layers.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { stackFromText, detectStack, enableLayer, disableLayer, listLayers } from '../../template/scripts/security-layers.mjs';
import { parseSecurity } from '../../cli/src/setup.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const TPL = join(ROOT, 'template');
const BIN = join(ROOT, 'cli', 'bin.js');
const cli = (args) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8' });
const layers = (target, ...a) => spawnSync(process.execPath, [join(target, 'scripts', 'security-layers.mjs'), ...a, '--dir', target], { encoding: 'utf8' });

function project(extra = []) {
  const dir = mkdtempSync(join(tmpdir(), 'sec-layers-'));
  const target = join(dir, 'proj');
  const r = cli(['init', target, '--source', ROOT, '--no-prompt', ...extra]);
  assert.equal(r.status, 0, r.stderr);
  return { dir, target };
}

test('the layers ship inert: in docs/optional-security, not in the files the tools read', () => {
  for (const f of ['ide-rules/cursorrules', 'ide-rules/copilot-instructions.md', 'ci/node.yml', 'ci/python.yml', 'ci/go.yml', 'devcontainer/node.json', 'devcontainer/python.json', 'devcontainer/go.json']) {
    assert.ok(existsSync(join(TPL, 'docs', 'optional-security', f)), f);
  }
  for (const f of ['.cursorrules', '.devcontainer', '.github/copilot-instructions.md', '.github/workflows/ai-security-check.yml']) assert.ok(!existsSync(join(TPL, f)), `${f} must not load for every project`);
});

test('every shipped workflow is pinned to commits with a read-only token, and every devcontainer is non-root and drops capabilities', () => {
  for (const s of ['node', 'python', 'go']) {
    const wf = readFileSync(join(TPL, 'docs', 'optional-security', 'ci', `${s}.yml`), 'utf8');
    assert.match(wf, /^permissions:\n  contents: read$/m, s);
    const uses = [...wf.matchAll(/^\s*- uses: (\S+)/gm)].map((m) => m[1]);
    assert.ok(uses.length >= 2, s);
    for (const u of uses) assert.match(u, /@[0-9a-f]{40}$/, `${s}: ${u}`);
    assert.match(wf, /security-check\.mjs --tracked/, `${s} runs the secrets scan over every tracked file`);
    const dc = JSON.parse(readFileSync(join(TPL, 'docs', 'optional-security', 'devcontainer', `${s}.json`), 'utf8'));
    assert.notEqual(dc.remoteUser, 'root');
    assert.deepEqual(dc.runArgs, ['--cap-drop=ALL', '--security-opt=no-new-privileges']);
    assert.deepEqual(dc.mounts, []);
  }
  assert.match(readFileSync(join(TPL, 'docs', 'optional-security', 'ci', 'node.yml'), 'utf8'), /npm ci --ignore-scripts/);
});

test('the stack is detected from the project, then from the Stack line, and is never guessed', () => {
  assert.equal(stackFromText('Next.js, TypeScript, Postgres'), 'node');
  assert.equal(stackFromText('FastAPI + Redis'), 'python');
  assert.equal(stackFromText('Go and Postgres'), 'go');
  assert.equal(stackFromText('TypeScript front, Python workers'), null, 'two stacks: ask');
  assert.equal(stackFromText(''), null);
  const dir = mkdtempSync(join(tmpdir(), 'sec-stack-'));
  try {
    assert.equal(detectStack(dir), null);
    writeFileSync(join(dir, 'go.mod'), 'module x\n');
    assert.equal(detectStack(dir), 'go');
    assert.throws(() => enableLayer(dir, 'nope'), /unknown layer/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('parseSecurity reads lists, all and none, and rejects an unknown name', () => {
  assert.deepEqual(parseSecurity('ci, ide-rules'), ['ide-rules', 'ci']);
  assert.deepEqual(parseSecurity('all'), ['ide-rules', 'ci', 'devcontainer']);
  for (const v of ['none', '', 'skip', undefined]) assert.deepEqual(parseSecurity(v), []);
  assert.throws(() => parseSecurity('ci,firewall'), /unknown security layer: firewall/);
});

test('init without the flag adds nothing; the first commit has none of the layers', () => {
  const { dir, target } = project();
  try {
    for (const f of ['.cursorrules', '.devcontainer', '.github/copilot-instructions.md', '.github/workflows/ai-security-check.yml']) assert.ok(!existsSync(join(target, f)), f);
    assert.match(layers(target, 'status').stdout, /off\s+ci/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('init --security all writes the three layers, asks for the stack when it cannot tell, and --stack settles it', () => {
  const { dir, target } = project(['--security', 'all']);
  try {
    assert.ok(existsSync(join(target, '.cursorrules')) && existsSync(join(target, '.github', 'copilot-instructions.md')), 'ide-rules need no stack');
    assert.ok(!existsSync(join(target, '.github', 'workflows', 'ai-security-check.yml')), 'a blank Stack line is not guessed');
    assert.ok(!existsSync(join(target, '.devcontainer', 'devcontainer.json')));
    const refused = layers(target, 'enable', 'ci');
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /--stack node\|python\|go/);
    const ok = layers(target, 'enable', 'all', '--stack', 'python');
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(readFileSync(join(target, '.github', 'workflows', 'ai-security-check.yml'), 'utf8'), /pip-audit/);
    assert.match(readFileSync(join(target, '.devcontainer', 'devcontainer.json'), 'utf8'), /python/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('init --security with a bad name fails before creating anything', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sec-bad-'));
  try {
    const target = join(dir, 'proj');
    const r = cli(['init', target, '--source', ROOT, '--no-prompt', '--security', 'firewall']);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr + r.stdout, /unknown security layer/);
    assert.ok(!existsSync(target) || readdirSync(target).length === 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('enable never overwrites a different file without --force, and disable leaves an edited file alone', () => {
  const { dir, target } = project();
  try {
    writeFileSync(join(target, 'package.json'), '{}\n');
    writeFileSync(join(target, '.cursorrules'), 'my own rules\n');
    const refused = layers(target, 'enable', 'ide-rules');
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /already exists and differs/);
    assert.equal(readFileSync(join(target, '.cursorrules'), 'utf8'), 'my own rules\n');
    assert.equal(layers(target, 'enable', 'ide-rules', '--force').status, 0);
    assert.equal(layers(target, 'enable', 'ci').status, 0, 'node detected from package.json');
    writeFileSync(join(target, '.github', 'workflows', 'ai-security-check.yml'), readFileSync(join(target, '.github', 'workflows', 'ai-security-check.yml'), 'utf8') + '# mine\n');
    const off = layers(target, 'disable', 'all');
    assert.equal(off.status, 0, off.stderr);
    assert.ok(!existsSync(join(target, '.cursorrules')), 'the shipped copy is removed');
    assert.ok(existsSync(join(target, '.github', 'workflows', 'ai-security-check.yml')), 'the edited workflow stays');
    assert.match(off.stdout, /kept \(edited\)/);
    assert.deepEqual(listLayers(target).map((l) => l.name), ['ide-rules', 'ci', 'devcontainer']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the bootstrap prompt in PROMPTS.md and README.md asks the security question and runs the script', () => {
  for (const f of ['PROMPTS.md', 'README.md']) {
    const t = readFileSync(join(ROOT, f), 'utf8');
    assert.match(t, /Optional security layers — any of `ide-rules`/, f);
    assert.match(t, /node scripts\/security-layers\.mjs enable <layer>/, f);
  }
});
