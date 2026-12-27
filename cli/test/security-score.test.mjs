// The Dash Shield score and AI Dash's Security page data: scripts/security-score.mjs and GET /api/security.
// Run: node --test cli/test/security-score.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseRoadmap, shieldScore, grade, readSecurity, STALE_DAYS } from '../../template/scripts/security-score.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const TEMPLATE = join(ROOT, 'template');
const item = (id, p, open = true) => ({ id, priority: p, open });
const NOW = new Date('2026-12-27T12:00:00');

const ROADMAP = `## P1
- [ ] SEC-001 (P1) Unescaped comment output — \`src/web/comments.ts:42\`. Stored XSS in the thread view. Fix: escape on render. Owner: dev-web-ui. Found: SECURITY_LOG_2026-12-20.md
## P3
- [x] SEC-002 (P3) Missing security headers — \`server/app.ts:10\`. No CSP. Fix: add helmet. Owner: dev-api-core. Found: SECURITY_LOG_2026-12-20.md. Closed by: SECURITY_LOG_2026-12-24.md
<!-- Item format:
- [ ] SEC-900 (P0) Example — \`a.ts:1\`. Not a finding. Fix: none. Owner: none. Found: none
-->
`;

test('parseRoadmap reads open and fixed items, and skips the example in the HTML comment', () => {
  const items = parseRoadmap(ROADMAP);
  assert.deepEqual(items.map((i) => [i.id, i.priority, i.open]), [['SEC-001', 'P1', true], ['SEC-002', 'P3', false]]);
  assert.equal(items[0].title, 'Unescaped comment output');
  assert.equal(items[0].location, 'src/web/comments.ts:42');
  assert.equal(items[0].owner, 'dev-web-ui');
  assert.equal(items[0].fix, 'escape on render');
  assert.equal(items[1].closedBy, 'SECURITY_LOG_2026-12-24.md');
});

test('the roadmap the template ships has no items and so no score', () => {
  const r = readSecurity(TEMPLATE, NOW);
  assert.equal(r.score, null);
  assert.equal(r.grade, 'Not scanned yet');
  assert.equal(r.counts.assessed, 0);
});

test('shieldScore: penalties per open item, a fix removes its penalty, and the scale stays inside 0..100', () => {
  const scan = { lastScan: '2026-12-26', now: NOW };
  assert.equal(shieldScore([], scan), 100, 'scanned and clean');
  assert.equal(shieldScore([item('a', 'P3'), item('b', 'P3')], scan), 94);
  assert.equal(shieldScore([item('a', 'P2'), item('b', 'P2')], scan), 84);
  assert.equal(shieldScore([item('a', 'P2'), item('b', 'P1', false)], scan), 92, 'a fixed item costs nothing');
  const many = Array.from({ length: 20 }, (_, i) => item(`x${i}`, 'P0'));
  assert.equal(shieldScore(many, scan), 0);
});

test('shieldScore: caps for an open P0, an open P1 and a stale scan', () => {
  const scan = { lastScan: '2026-12-26', now: NOW };
  assert.equal(shieldScore([item('a', 'P0')], scan), 25, '100 - 40 = 60, capped at 25');
  assert.equal(shieldScore([item('a', 'P1')], scan), 70, '100 - 20 = 80, capped at 70');
  assert.equal(shieldScore([], { lastScan: '2026-11-01', now: NOW }), 80, 'scan older than the stale limit');
  assert.equal(shieldScore([], { lastScan: '2026-11-27', now: NOW }), 100, '30 whole days is not stale yet');
  assert.equal(shieldScore([], { lastScan: '2026-11-26', now: NOW }), 80, '31 whole days is');
});

test('shieldScore is null when nothing was ever assessed, and grades follow the bands', () => {
  assert.equal(shieldScore([], { now: NOW }), null);
  assert.deepEqual([100, 90, 89, 75, 74, 50, 49, 25, 24, 0].map(grade), ['Strong', 'Strong', 'Good', 'Good', 'Fair', 'Fair', 'Weak', 'Weak', 'Critical', 'Critical']);
  assert.equal(grade(null), 'Not scanned yet');
});

function project() {
  const dir = mkdtempSync(join(tmpdir(), 'dash-shield-'));
  mkdirSync(join(dir, 'security'), { recursive: true });
  writeFileSync(join(dir, 'security', 'SECURITY_ROADMAP.md'), ROADMAP);
  writeFileSync(join(dir, 'security', 'SECURITY_LOG_2026-12-20.md'), 'scanned-commit: aaaaaaa1\n');
  writeFileSync(join(dir, 'security', 'SECURITY_LOG_2026-12-24_1530.md'), 'scanned-commit: bbbbbbb2\n');
  return dir;
}

test('readSecurity: counts, newest scan first, score from the open items', () => {
  const dir = project();
  try {
    const r = readSecurity(dir, NOW);
    assert.deepEqual(r.counts, { assessed: 2, open: 1, fixed: 1, byPriority: { P0: 0, P1: 1, P2: 0, P3: 0 } });
    assert.equal(r.score, 70);
    assert.equal(r.grade, 'Fair');
    assert.equal(r.lastScan, '2026-12-24');
    assert.equal(r.daysSinceScan, 3);
    assert.equal(r.stale, false);
    assert.deepEqual(r.scans.map((s) => [s.date, s.time, s.scannedCommit]), [['2026-12-24', '15:30', 'bbbbbbb2'], ['2026-12-20', '', 'aaaaaaa1']]);
    const cli = spawnSync(process.execPath, [join(TEMPLATE, 'scripts', 'security-score.mjs'), '--dir', dir, '--json'], { encoding: 'utf8' });
    assert.equal(cli.status, 0);
    assert.equal(JSON.parse(cli.stdout).counts.open, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('GET /api/security serves the page data to this origin only, and the page is wired into the menu', async () => {
  const dir = project();
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir });
  mkdirSync(join(dir, 'ai-dash'), { recursive: true });
  writeFileSync(join(dir, 'ai-dash', 'index.html'), 'x');
  execFileSync('git', ['add', '-A'], { cwd: dir });
  execFileSync('git', ['-c', 'user.email=t@e.test', '-c', 'user.name=t', 'commit', '-q', '-m', 'init'], { cwd: dir });
  const port = 4661;
  const child = spawn(process.execPath, [join(TEMPLATE, 'scripts', 'ai-dash.mjs'), '--port', String(port)], { cwd: dir, stdio: 'ignore' });
  try {
    for (let i = 0; i < 80; i++) {
      try { if ((await fetch(`http://127.0.0.1:${port}/api/config`)).status) break; } catch { /* not up yet */ }
      await new Promise((r) => setTimeout(r, 50));
    }
    const ok = await fetch(`http://127.0.0.1:${port}/api/security`);
    assert.equal(ok.status, 200);
    const body = await ok.json();
    assert.equal(body.score, 70);
    assert.equal(body.open[0].id, 'SEC-001');
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/security`, { headers: { Origin: 'http://evil.example' } })).status, 400);
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/security`, { method: 'POST' })).status, 405);
  } finally { child.kill(); rmSync(dir, { recursive: true, force: true }); }
  const html = readFileSync(join(TEMPLATE, 'ai-dash', 'index.html'), 'utf8');
  for (const needle of ['data-nav="security"', 'id="security"', 'api/security', 'Dash Shield', 'id="shield-mini"', 'id="shield-chip"']) assert.ok(html.includes(needle), needle);
});

test('the published data.json never carries findings', () => {
  const data = readFileSync(join(TEMPLATE, 'ai-dash', 'data.json'), 'utf8');
  assert.ok(!/SEC-\d{3}|SECURITY_ROADMAP|Dash Shield/.test(data));
});
