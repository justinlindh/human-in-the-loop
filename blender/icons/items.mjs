#!/usr/bin/env node
// The furniture pictures: every shop item, as the game builds it, rendered in the interface kit's style
// (matt moulded plastic, no outline, lit from the upper left, a clear background).
//   node blender/icons/items.mjs [--only couch,desk] [--check]
// Writes public/icons/items/<itemId>.webp at twice the largest size it is shown, and notes each model's
// fingerprint in blender/icons/items.json. --check renders nothing: it lists the pictures whose model has
// changed since and exits 1 if there are any.
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { PICTURES, itemMeshes, fingerprint } from './item-models.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url)), OUT = join(ROOT, 'public/icons/items'), NOTES = join(ROOT, 'blender/icons/items.json');
const SIZE = 128, QUALITY = 86;

const argv = process.argv.slice(2), fail = (msg) => { console.error(`items: ${msg}`); process.exit(2); };
let only = null, check = false;
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--check') check = true;
  else if (argv[i] === '--only') only = (argv[++i] ?? fail('--only needs item ids, such as couch,desk')).split(',');
  else fail(`unknown option ${argv[i]} (want --only <ids> or --check)`);
}
const wrong = (only ?? []).filter((id) => !PICTURES[id]);
if (wrong.length) fail(`no picture is defined for ${wrong.join(', ')} (have ${Object.keys(PICTURES).join(', ')})`);
const ids = only ?? Object.keys(PICTURES);

// The exporter reads its buffers through FileReader, which Node lacks.
globalThis.FileReader ??= class {
  readAsArrayBuffer(blob) { blob.arrayBuffer().then((r) => { this.result = r; this.onloadend?.(); }); }
};
const glb = (group) => new Promise((ok, no) => new GLTFExporter().parse(group, (r) => ok(Buffer.from(r)), no, { binary: true }));
const notes = existsSync(NOTES) ? JSON.parse(readFileSync(NOTES, 'utf8')) : {};

if (check) {
  const old = [];
  for (const id of ids) if (notes[id] !== fingerprint(await itemMeshes(id)) || !existsSync(join(OUT, `${id}.webp`))) old.push(id);
  if (old.length) console.error(`items: missing, or older than the model: ${old.join(', ')}. Run node blender/icons/items.mjs --only ${old.join(',')}`);
  else console.log(`items: ${ids.length} pictures match their models`);
  process.exit(old.length ? 1 : 0);
}

// Each command runs in a process group of its own, so an interrupt stops Blender under the render lock too.
let child = null;
const run = (cmd, args) => new Promise((ok) => {
  let said = '';
  child = spawn(cmd, args, { cwd: ROOT, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { said = (said + d).slice(-1500); });
  child.on('error', (e) => fail(`${cmd} did not start: ${e.message}`));
  child.on('close', (code, signal) => { child = null; if (code === 0) ok(); else fail(`${cmd} failed (${code ?? signal}):\n${said}`); });
});
const cache = join(process.env.TMPDIR ?? join(homedir(), '.cache/hitl-ci/tmp'));
mkdirSync(cache, { recursive: true });
const tmp = mkdtempSync(join(cache, 'items-'));
process.on('exit', () => rmSync(tmp, { recursive: true, force: true }));
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { if (child) try { process.kill(-child.pid, 'SIGTERM'); } catch { /* already gone */ } console.error('items: stopped, no picture changed'); process.exit(130); });
const prints = {};
for (const id of ids) { const g = await itemMeshes(id); prints[id] = fingerprint(g); writeFileSync(join(tmp, `${id}.glb`), await glb(g)); }
await run('scripts/with-render-lock.sh',['--gpu', 'nice', '-n', '10', 'blender', '-b', '--factory-startup', '--python-exit-code', '1', '-P', 'blender/icons/render_items.py', '--', tmp]);
for (const id of ids) await run('magick', [join(tmp, `${id}.png`), '-filter', 'Lanczos', '-resize', `${SIZE}x${SIZE}`, '-unsharp', '0x0.6+0.5+0', '-quality', String(QUALITY), join(tmp, `${id}.webp`)]);
// Every picture is ready: only now does anything in the checkout change.
mkdirSync(OUT, { recursive: true });
for (const id of ids) { copyFileSync(join(tmp, `${id}.webp`), join(OUT, `${id}.webp`)); notes[id] = prints[id]; console.log(`items: ${id}.webp`); }
writeFileSync(NOTES, JSON.stringify(Object.fromEntries(Object.entries(notes).filter(([id]) => PICTURES[id]).sort(([a], [b]) => (a < b ? -1 : 1))), null, 1) + '\n');
process.exit(0);
