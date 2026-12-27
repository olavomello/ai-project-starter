#!/usr/bin/env node
// Reads security/SECURITY_ROADMAP.md and the SECURITY_LOG_*.md reports the sys-security-check agent keeps, and
// turns them into what AI Dash's Security page shows: every item assessed, what is fixed, what is still open,
// and the Dash Shield score (0 to 100).
//
//   node scripts/security-score.mjs [--json] [--dir <project>]
//
// Dash Shield score. Counts OPEN items only; fixing an item takes its penalty away, it never adds a bonus.
//   start at 100, minus 40 per open P0, 20 per P1, 8 per P2, 3 per P3 (floor 0), then two caps:
//   an open P0 caps the score at 25, an open P1 at 70 (a critical issue cannot read as "good");
//   a last scan older than 30 days caps it at 80 (an old clean result is not proof).
// No scan ever (no log and no item) gives no score (`null`, shown as "not scanned yet"): an empty roadmap
// that was never filled in is not a secure project. Grades: 90+ Strong, 75+ Good, 50+ Fair, 25+ Weak, else Critical.
// Item text is data copied from the roadmap, which by rule never holds a secret's value. Zero dependencies.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const PENALTY = { P0: 40, P1: 20, P2: 8, P3: 3 };
export const STALE_DAYS = 30;
const ITEM = /^-\s*\[( |x|X)\]\s+(SEC-\d+)\s+\((P[0-3])\)\s+(.*)$/;

const field = (text, label, stop) => {
  const m = new RegExp(`${label}:\\s*(.+?)(?=\\s+(?:${stop}):|$)`, 'i').exec(text);
  return m ? m[1].trim().replace(/\.$/, '') : '';
};

/** Parses the roadmap into items: `{ id, priority, open, title, location, what, fix, owner, found, closedBy }`. */
export function parseRoadmap(text) {
  const items = [];
  // The roadmap template carries an example item inside an HTML comment: it is not a finding.
  for (const raw of String(text).replace(/\r\n/g, '\n').replace(/<!--[\s\S]*?-->/g, '').split('\n')) {
    const m = ITEM.exec(raw.trim());
    if (!m) continue;
    const body = m[4];
    const [head, ...rest] = body.split(/\s+[—–]\s+/);
    const detail = rest.join(' — ');
    const loc = /`([^`]+)`/.exec(detail) || /`([^`]+)`/.exec(body);
    const stop = 'Fix|Owner|Found|Closed|Closed by|Resolved';
    items.push({
      id: m[2], priority: m[3], open: m[1] === ' ',
      title: head.replace(/`/g, '').trim(),
      location: loc ? loc[1] : '',
      what: detail.replace(/`[^`]+`\.?\s*/, '').split(/\s+(?:Fix|Owner|Found|Closed|Resolved)/i)[0].trim(),
      fix: field(body, 'Fix', stop), owner: field(body, 'Owner', stop), found: field(body, 'Found', stop),
      closedBy: field(body, 'Closed by', stop) || field(body, 'Closed', stop) || field(body, 'Resolved', stop),
    });
  }
  return items;
}

/** `SECURITY_LOG_2026-12-01[_1530].md` -> `{ file, date, scannedCommit }`, newest first. */
export function readLogs(dir) {
  const secDir = join(dir, 'security');
  if (!existsSync(secDir)) return [];
  return readdirSync(secDir)
    .map((f) => /^SECURITY_LOG_(\d{4}-\d{2}-\d{2})(?:_(\d{4}))?\.md$/.exec(f))
    .filter(Boolean)
    .map((m) => {
      const text = readFileSync(join(secDir, m[0]), 'utf8');
      const c = /scanned-commit:\s*([0-9a-f]{7,40})/i.exec(text);
      return { file: m[0], date: m[1], time: m[2] ? `${m[2].slice(0, 2)}:${m[2].slice(2)}` : '', scannedCommit: c ? c[1] : '' };
    })
    .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
}

export function grade(score) {
  if (score === null) return 'Not scanned yet';
  return score >= 90 ? 'Strong' : score >= 75 ? 'Good' : score >= 50 ? 'Fair' : score >= 25 ? 'Weak' : 'Critical';
}

/** The Dash Shield score for a set of items, or `null` when nothing was ever assessed. */
export function shieldScore(items, { lastScan = '', now = new Date() } = {}) {
  if (!items.length && !lastScan) return null;
  const open = items.filter((i) => i.open);
  let score = 100 - open.reduce((n, i) => n + PENALTY[i.priority], 0);
  if (open.some((i) => i.priority === 'P0')) score = Math.min(score, 25);
  if (open.some((i) => i.priority === 'P1')) score = Math.min(score, 70);
  if (lastScan && Math.floor((now - new Date(`${lastScan}T00:00:00`)) / 86400000) > STALE_DAYS) score = Math.min(score, 80);
  return Math.max(0, Math.min(100, score));
}

const commitsSince = (dir, sha) => {
  if (!sha) return null;
  try { return Number(execFileSync('git', ['-C', dir, 'rev-list', '--count', `${sha}..HEAD`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()); } catch { return null; }
};

/** Everything the Security page needs, from the project's `security/` folder. */
export function readSecurity(dir = '.', now = new Date()) {
  const rp = join(dir, 'security', 'SECURITY_ROADMAP.md');
  const items = existsSync(rp) ? parseRoadmap(readFileSync(rp, 'utf8')) : [];
  const logs = readLogs(dir);
  const lastScan = logs[0]?.date || '';
  const score = shieldScore(items, { lastScan, now });
  const open = items.filter((i) => i.open);
  const days = lastScan ? Math.floor((now - new Date(`${lastScan}T00:00:00`)) / 86400000) : null;
  return {
    score, grade: grade(score), lastScan, daysSinceScan: days, stale: days !== null && days > STALE_DAYS,
    commitsSinceScan: commitsSince(dir, logs[0]?.scannedCommit),
    counts: { assessed: items.length, open: open.length, fixed: items.length - open.length, byPriority: Object.fromEntries(['P0', 'P1', 'P2', 'P3'].map((p) => [p, open.filter((i) => i.priority === p).length])) },
    open, fixed: items.filter((i) => !i.open), scans: logs.slice(0, 8),
  };
}

function main(argv) {
  const di = argv.indexOf('--dir');
  const r = readSecurity(di >= 0 ? argv[di + 1] : '.');
  if (argv.includes('--json')) { console.log(JSON.stringify(r, null, 2)); return 0; }
  console.log(`Dash Shield: ${r.score === null ? 'not scanned yet' : `${r.score}/100 (${r.grade})`}`);
  console.log(`assessed ${r.counts.assessed}, fixed ${r.counts.fixed}, open ${r.counts.open} (P0 ${r.counts.byPriority.P0}, P1 ${r.counts.byPriority.P1}, P2 ${r.counts.byPriority.P2}, P3 ${r.counts.byPriority.P3})`);
  if (r.lastScan) console.log(`last scan ${r.lastScan}${r.stale ? ` (${r.daysSinceScan} days ago: stale)` : ''}`);
  for (const i of r.open) console.log(`- ${i.priority} ${i.id} ${i.title}${i.location ? ` (${i.location})` : ''}`);
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exit(main(process.argv.slice(2)));
