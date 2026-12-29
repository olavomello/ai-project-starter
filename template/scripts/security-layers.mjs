#!/usr/bin/env node
// The starter's optional security layers. They ship inert in docs/optional-security/; enabling one copies its
// files to where the tool that reads them looks, adapted to the project's stack. Used by `ai-project-starter
// init` (the setup question), by the bootstrap prompt, and by hand.
//
//   ide-rules     .cursorrules and .github/copilot-instructions.md: the supply-chain and code-safety rules
//                 for assistants that do not read AGENTS.md. (Claude Code reads AGENTS.md and its hooks.)
//   ci            .github/workflows/ai-security-check.yml: on pull requests, a dependency audit with
//                 lifecycle scripts off, the exposed-secrets scan, and static analysis (Semgrep).
//   devcontainer  .devcontainer/devcontainer.json: a container for VS Code with a non-root user, no
//                 capabilities, no-new-privileges and no extra mounts.
//
// Usage:
//   node scripts/security-layers.mjs list|status [--dir <path>] [--json]
//   node scripts/security-layers.mjs enable  <layer|all> [--stack node|python|go] [--dir <path>] [--force]
//   node scripts/security-layers.mjs disable <layer|all> [--dir <path>]
//
// The stack is detected from package.json, pyproject.toml / requirements.txt or go.mod, then from the Stack line
// of AGENTS.md; if it cannot be told, `ci` and `devcontainer` ask for --stack instead of guessing.
// `enable` never overwrites a file that differs from the shipped one unless --force; `disable` removes a file
// only while it is still identical to the shipped copy. Zero dependencies.
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';

export const STACKS = ['node', 'python', 'go'];
const SRC = (dir) => join(dir, 'docs', 'optional-security');

/** layer -> [[source under docs/optional-security, destination in the project]]; `${stack}` is filled in. */
export const LAYERS = {
  'ide-rules': { needsStack: false, files: [['ide-rules/cursorrules', '.cursorrules'], ['ide-rules/copilot-instructions.md', '.github/copilot-instructions.md']], what: 'rules for assistants that do not read AGENTS.md' },
  ci: { needsStack: true, files: [['ci/${stack}.yml', '.github/workflows/ai-security-check.yml']], what: 'pull-request audit, secrets scan and Semgrep' },
  devcontainer: { needsStack: true, files: [['devcontainer/${stack}.json', '.devcontainer/devcontainer.json']], what: 'isolated VS Code container, non-root, no capabilities' },
};

/** The stack from the project's own files, then from the Stack line of AGENTS.md; null when it cannot be told. */
export function detectStack(dir = '.') {
  const has = (f) => existsSync(join(dir, f));
  if (has('package.json')) return 'node';
  if (has('pyproject.toml') || has('requirements.txt') || has('setup.py')) return 'python';
  if (has('go.mod')) return 'go';
  try {
    const m = readFileSync(join(dir, 'AGENTS.md'), 'utf8').match(/^- Stack:(.*)$/m);
    return stackFromText(m ? m[1] : '');
  } catch { return null; }
}

/** Maps free text such as "Next.js, Postgres" to a stack; null when none or several different ones match. */
export function stackFromText(text) {
  const t = (text || '').toLowerCase();
  const hits = new Set();
  if (/\b(node|nodejs|typescript|javascript|react|next(\.?js)?|vue|svelte|express|nest(js)?|deno|bun)\b/.test(t)) hits.add('node');
  if (/\b(python|django|flask|fastapi|pandas)\b/.test(t)) hits.add('python');
  if (/\b(go|golang)\b/.test(t)) hits.add('go');
  return hits.size === 1 ? [...hits][0] : null;
}

const plan = (dir, layer, stack) => LAYERS[layer].files.map(([s, d]) => [join(SRC(dir), s.replace('${stack}', stack || '')), join(dir, d), d]);
const same = (a, b) => existsSync(a) && existsSync(b) && readFileSync(a).equals(readFileSync(b));

/** Each layer and whether its files are in place. */
export function listLayers(dir = '.') {
  const stack = detectStack(dir);
  return Object.entries(LAYERS).map(([name, l]) => {
    const files = l.files.map(([, d]) => d);
    return { name, what: l.what, needsStack: l.needsStack, files, enabled: files.every((d) => existsSync(join(dir, d))), stack: l.needsStack ? stack : null };
  });
}

export function enableLayer(dir, layer, { stack, force = false } = {}) {
  if (!LAYERS[layer]) throw new Error(`unknown layer "${layer}" (choose ${Object.keys(LAYERS).join(', ')})`);
  const st = stack || (LAYERS[layer].needsStack ? detectStack(dir) : null);
  if (LAYERS[layer].needsStack) {
    if (!st) throw new Error(`cannot tell the stack of this project; run again with --stack ${STACKS.join('|')}`);
    if (!STACKS.includes(st)) throw new Error(`unknown stack "${st}" (choose ${STACKS.join(', ')})`);
  }
  const written = [];
  for (const [from, to, rel] of plan(dir, layer, st)) {
    if (!existsSync(from)) throw new Error(`the shipped file is missing: ${from.slice(dir.length + 1)}`);
    if (existsSync(to) && !same(from, to) && !force) throw new Error(`${rel} already exists and differs; keep it, or run again with --force to replace it`);
    mkdirSync(dirname(to), { recursive: true });
    writeFileSync(to, readFileSync(from));
    written.push(rel);
  }
  return { layer, stack: st, written };
}

/** Removes the layer's files only while they are still the shipped ones; reports what it kept. */
export function disableLayer(dir, layer) {
  if (!LAYERS[layer]) throw new Error(`unknown layer "${layer}"`);
  const removed = [], kept = [];
  const stacks = LAYERS[layer].needsStack ? STACKS : [null];
  for (const [, to, rel] of plan(dir, layer, stacks[0])) {
    if (!existsSync(to)) continue;
    const shipped = stacks.some((s) => plan(dir, layer, s).some(([f, t]) => t === to && same(f, to)));
    if (shipped) { rmSync(to); removed.push(rel); } else kept.push(rel);
  }
  return { layer, removed, kept };
}

function parse(argv) {
  const o = { _: [], dir: '.', stack: null, force: false, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dir') o.dir = argv[++i];
    else if (a === '--stack') o.stack = argv[++i];
    else if (a === '--force') o.force = true;
    else if (a === '--json') o.json = true;
    else o._.push(a);
  }
  return o;
}

function main(argv) {
  const o = parse(argv);
  const [cmd, which] = o._;
  const names = which === 'all' ? Object.keys(LAYERS) : which ? [which] : [];
  try {
    if (!cmd || cmd === 'list' || cmd === 'status') {
      const rows = listLayers(o.dir);
      if (o.json) console.log(JSON.stringify(rows, null, 2));
      else for (const r of rows) console.log(`${r.enabled ? 'on ' : 'off'}  ${r.name.padEnd(13)} ${r.what}${r.stack ? ` [${r.stack}]` : ''}`);
      return 0;
    }
    if (!names.length) { console.error('usage: security-layers.mjs enable|disable <ide-rules|ci|devcontainer|all>'); return 1; }
    for (const n of names) {
      if (cmd === 'enable') { const r = enableLayer(o.dir, n, { stack: o.stack, force: o.force }); console.log(`${n}: wrote ${r.written.join(', ')}${r.stack ? ` (${r.stack})` : ''}`); }
      else if (cmd === 'disable') { const r = disableLayer(o.dir, n); console.log(`${n}: removed ${r.removed.join(', ') || 'nothing'}${r.kept.length ? `; kept (edited) ${r.kept.join(', ')}` : ''}`); }
      else { console.error(`unknown command "${cmd}"`); return 1; }
    }
    return 0;
  } catch (e) { console.error(`security-layers: ${e.message}`); return 1; }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exit(main(process.argv.slice(2)));
