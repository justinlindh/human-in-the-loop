#!/usr/bin/env node
// The pictures the interface shows: every furniture item and every stage of what the company is for, as the
// game builds them, and the things of topics.py for product categories, research, training, product sizes and eras. It also makes the marks
// over people's heads (src/render/emotes.js), the mood faces, and any kind without a size in SHOWN, which the topics manifest leaves out. All
// are rendered in the interface kit's style (matt moulded plastic, no outline, lit from the upper left, a
// clear background).
//   node blender/icons/items.mjs [--only couch,cat.notes] [--check]
// Writes public/icons/items/<itemId>.webp and public/icons/topics/<kind.id>.webp at twice the largest size
// they are shown (the eras stand 72 px tall on their arrival card and hang framed on the office wall), and
// notes a fingerprint of what each was made from in blender/icons/items.json. --check renders nothing: it
// lists the pictures that are out of date and exits 1 if there are any.
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { PICTURES, PIECES, itemMeshes, fingerprint } from './item-models.mjs';
import { TOPICS, topicPrint } from './topic-prints.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url)), ICONS = join(ROOT, 'public/icons'), NOTES = join(ROOT, 'blender/icons/items.json');
const QUALITY = 86, sizeOf = (id) => (/^(era|mark|ambition)\./.test(id) ? 256 : 128);
const ALL = [...Object.keys(PICTURES), ...PIECES, ...TOPICS], isTopic = (id) => TOPICS.includes(id);
const LISTED = [...PIECES, ...TOPICS], fileOf = (id) => `${LISTED.includes(id) ? 'topics' : 'items'}/${id}.webp`;
// The size each kind of topic is shown at where the interface names none. A kind without one stays out of
// the manifest, so the interface goes on showing its own glyph.
const SHOWN = { cat: 30, research: 34, train: 36, size: 30, era: 24, angle: 44, audience: 56, model: 44, press: 32, ambition: 100 };

const argv = process.argv.slice(2), fail = (msg) => { console.error(`items: ${msg}`); process.exit(2); };
let only = null, check = false;
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--check') check = true;
  else if (argv[i] === '--only') only = (argv[++i] ?? fail('--only needs picture ids, such as couch,cat.notes')).split(',');
  else fail(`unknown option ${argv[i]} (want --only <ids> or --check)`);
}
const wrong = (only ?? []).filter((id) => !ALL.includes(id));
if (wrong.length) fail(`no picture is defined for ${wrong.join(', ')} (have ${ALL.join(', ')})`);
const ids = only ?? ALL;

// The exporter reads its buffers through FileReader, which Node lacks.
globalThis.FileReader ??= class {
  readAsArrayBuffer(blob) { blob.arrayBuffer().then((r) => { this.result = r; this.onloadend?.(); }); }
};
const glb = (group) => new Promise((ok, no) => new GLTFExporter().parse(group, (r) => ok(Buffer.from(r)), no, { binary: true }));
const notes = existsSync(NOTES) ? JSON.parse(readFileSync(NOTES, 'utf8')) : {};

if (check) {
  const old = [];
  for (const id of ids) if (notes[id] !== (isTopic(id) ? topicPrint(id) : fingerprint(await itemMeshes(id))) || !existsSync(join(ICONS, fileOf(id)))) old.push(id);
  if (old.length) console.error(`items: missing, or older than what they show: ${old.join(', ')}. Run node blender/icons/items.mjs --only ${old.join(',')}`);
  else console.log(`items: ${ids.length} pictures are up to date`);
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
const prints = {}, topics = ids.filter(isTopic);
for (const id of ids) {
  if (isTopic(id)) { prints[id] = topicPrint(id); continue; }
  const g = await itemMeshes(id);
  prints[id] = fingerprint(g);
  writeFileSync(join(tmp, `${id}.glb`), await glb(g));
}
await run('scripts/with-render-lock.sh', ['--gpu', 'nice', '-n', '10', 'blender', '-b', '--factory-startup', '--python-exit-code', '1', '-P', 'blender/icons/render_items.py', '--', tmp, ...(topics.length ? [topics.join()] : [])]);
for (const id of ids) await run('magick', [join(tmp, `${id}.png`), '-filter', 'Lanczos', '-resize', `${sizeOf(id)}x${sizeOf(id)}`, '-unsharp', '0x0.6+0.5+0', '-quality', String(QUALITY), join(tmp, `${id}.webp`)]);
// Every picture is ready: only now does anything in the checkout change.
const write = (file, data) => writeFileSync(file, JSON.stringify(data, null, 1) + '\n');
for (const dir of ['items', 'topics']) mkdirSync(join(ICONS, dir), { recursive: true });
for (const id of ids) { copyFileSync(join(tmp, `${id}.webp`), join(ICONS, fileOf(id))); notes[id] = prints[id]; console.log(`items: ${fileOf(id)}`); }
write(NOTES, Object.fromEntries(Object.entries(notes).filter(([id]) => ALL.includes(id)).sort(([a], [b]) => (a < b ? -1 : 1))));
write(join(ICONS, 'topics/manifest.json'), Object.fromEntries(LISTED.filter((id) => SHOWN[id.split('.')[0]] && existsSync(join(ICONS, fileOf(id)))).sort().map((id) => [id, { file: fileOf(id), size: SHOWN[id.split('.')[0]] }])));
process.exit(0);
