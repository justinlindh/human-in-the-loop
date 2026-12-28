#!/usr/bin/env node
// Does a dependency change reach what the game is built with or runs on? Compares the lockfile of the
// tree with the merge base's: every package installed for a direct dependency that is not a release tool.
// Exit 0 when one of them differs (their names on stdout), 1 when none does, 2 when it cannot tell.
// Usage: node scripts/ci-game-deps.mjs [--root <tree>] [--base <ref>]   (defaults: ., origin/main)
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Only scripts/release.sh uses these. Anything not listed counts as the game's.
const RELEASE_TOOL = /^(semantic-release$|@semantic-release\/|conventional-changelog)/;

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };

// The lockfile entries the game's direct dependencies install, resolved the way Node looks them up.
function gameTree(lock) {
  const packages = lock.packages;
  const find = (from, name) => {
    for (let dir = from; ; dir = dir.slice(0, Math.max(0, dir.lastIndexOf('/node_modules/')))) {
      const path = `${dir ? `${dir}/` : ''}node_modules/${name}`;
      if (packages[path]) return path;
      if (!dir) return null;
    }
  };
  const out = new Map();
  const walk = (from, deps) => {
    for (const name of Object.keys(deps)) {
      const path = find(from, name);
      if (!path || out.has(path)) continue;
      const p = packages[path];
      out.set(path, `${p.version} ${p.resolved ?? ''} ${p.integrity ?? ''}`);
      walk(path, { ...p.dependencies, ...p.optionalDependencies, ...p.peerDependencies });
    }
  };
  const root = packages[''];
  const direct = { ...root.dependencies, ...root.devDependencies, ...root.optionalDependencies };
  walk('', Object.fromEntries(Object.entries(direct).filter(([name]) => !RELEASE_TOOL.test(name))));
  return out;
}

try {
  const root = arg('root', '.');
  const git = (...a) => execFileSync('git', ['-C', root, ...a], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });
  const mb = git('merge-base', arg('base', 'origin/main'), 'HEAD').trim();
  const before = gameTree(JSON.parse(git('show', `${mb}:package-lock.json`)));
  const after = gameTree(JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')));
  const changed = new Set();
  for (const path of new Set([...before.keys(), ...after.keys()])) {
    if (before.get(path) !== after.get(path)) changed.add(path.split('node_modules/').pop());
  }
  if (!changed.size) process.exit(1);
  // Direct dependencies first: they are what the update is about.
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const direct = [...changed].filter((n) => pkg.dependencies?.[n] || pkg.devDependencies?.[n]).sort();
  const rest = changed.size - direct.length;
  console.log(direct.length ? `${direct.join(', ')}${rest ? ` and ${rest} under them` : ''}` : `${[...changed].sort().slice(0, 5).join(', ')}${changed.size > 5 ? ` and ${changed.size - 5} more` : ''}`);
} catch (e) {
  console.error(`ci-game-deps: ${e.message}`);
  process.exit(2);
}
