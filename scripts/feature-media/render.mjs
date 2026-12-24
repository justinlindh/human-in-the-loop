#!/usr/bin/env node
// Renders feature media from scripts/feature-media/manifest.js: each item is a capture.js item (so capture.js
// records it through the real game loop), plus the files to make from the recording:
//   out: [{ path, size, crop?, from?, seconds?, fps?, loop?, poster?, webm? }]
//     path     where the file goes under --out (its extension picks the kind: .webp still, .mp4 clip)
//     size     WxH of the file; the recording is cropped (crop: { x, y, w, h }, fractions of the
//              frame) then scaled and centre-cut to it
//     from     seconds into the recording: a still takes that frame (it must be one of the item's
//              screenshots), a clip starts there
//     seconds  a clip's length; fps its frame rate (default 30)
//     loop     'xfade' (the default) blends the last loop seconds into the first, so the clip loops
//              without a jump; 'none' leaves it as recorded
//     wrap     seconds into the cut where the file starts: what comes before follows at the end, so a
//              loop can open (and take its poster) on a later shot; silent, and only with loop 'none'
//     poster   a .webp path for the clip's first frame; webm: true adds a VP9 copy next to the MP4
// An item may set record: 'WxH' (default 1920x1080) to record at another size, say 3840x2160 for a
// still cropped tight at native resolution; crops stay fractions of the frame.
// npm run feature-media -- [--only id,id] [--out shots/feature-media] [--compare <dir>] [--keep-raw] [--sheet]
//   --sheet    writes <out>/sheet.png, one labelled contact sheet of this run's files (scripts/tools/media-sheet.mjs)
//   --compare  prints each file's size next to the same path in <dir> (a site checkout, say)
// Recordings are 30 fps; capture.js takes a GPU render slot.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { itemBase, itemStatus, recordItem, clearItem } from '../../blender/checks/cache.mjs';

const USAGE = `usage: npm run feature-media -- [--only id,id] [--out <dir>] [--compare <dir>] [--manifest <file>] [--keep-raw] [--sheet] [--publish]
       npm run feature-media -- --check | --write-baseline | --stale`;
const OPTIONS = {
  ...Object.fromEntries(['manifest', 'out', 'compare', 'only'].map((k) => [k, { type: 'string' }])),
  ...Object.fromEntries(['check', 'write-baseline', 'stale', 'publish', 'keep-raw', 'sheet', 'help'].map((k) => [k, { type: 'boolean' }])),
};
let flags;
try { flags = parseArgs({ options: OPTIONS }).values; }
catch (e) { console.error(`feature-media: ${e.message}\n${USAGE}`); process.exit(2); }
if (flags.help) { console.log(USAGE); process.exit(0); }
// --check (and --write-baseline) answer from the docs and manifests alone: nothing is rendered.
if (flags.check || flags['write-baseline']) {
  const { check } = await import('./check.mjs');
  process.exit(await check({ writeBaseline: !!flags['write-baseline'] }));
}
const MANIFEST = resolve(flags.manifest ?? 'scripts/feature-media/manifest.js');
const OUT = resolve(flags.out ?? 'shots/feature-media');
const RAW = join(OUT, '.raw');
const compare = flags.compare ?? null;
const { ITEMS } = await import(pathToFileURL(MANIFEST).href);
const only = flags.only?.split(',');
// An item that publishes (`publish: true`) puts its outputs on the feature-media branch under the stable name
// <item id>.<ext>, or its out entry's `publishAs`.
const TOOL_FILES = ['scripts/feature-media/render.mjs', 'scripts/capture.js'];
const baseOf = (it) => itemBase('feature-media', it, TOOL_FILES);
// --stale: the publishing items whose spec, tools or loaded files changed since their last published render
// (or that were never published), one id per line.
if (flags.stale) {
  for (const it of ITEMS.filter((i) => i.publish)) if (!itemStatus('feature-media', it.id, baseOf(it)).upToDate) console.log(it.id);
  process.exit(0);
}
const publishing = !!flags.publish;
if (publishing && !only) { console.error('feature-media: --publish needs --only <id,id>'); process.exit(2); }
const unknown = (only ?? []).filter((id) => !ITEMS.some((it) => it.id === id));
if (unknown.length) { console.error(`feature-media: --only names no manifest item: ${unknown.join(', ')}`); process.exit(2); }
const items = ITEMS.filter((it) => !only || only.includes(it.id));
if (!items.length) { console.error(`feature-media: nothing matches --only ${only}`); process.exit(1); }
if (publishing) {
  const bad = items.filter((i) => !i.publish).map((i) => i.id);
  if (bad.length) { console.error(`feature-media: --publish: ${bad.join(', ')} has no \`publish: true\` in the manifest`); process.exit(2); }
  for (const it of items) clearItem('feature-media', it.id);
}

// Encodes run niced, under a timeout, like every heavy job on the shared machine.
const run = (cmd, args, what) => {
  if (cmd === 'ffmpeg') { args = ['-n', '10', 'timeout', '600', 'ffmpeg', ...args]; cmd = 'nice'; }
  const r = spawnSync(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', maxBuffer: 64 << 20 });
  if (r.status !== 0) throw new Error(`${what}: ${cmd} exited ${r.status}: ${(r.stderr || r.stdout).trim().split('\n').slice(-3).join(' | ')}`);
  return r.stdout;
};
const REC = '1920x1080', FPS0 = 30;
// ffmpeg crop + scale + centre-cut to WxH, for a recording of W0xH0.
const vf = (o, [W0, H0]) => {
  const [w, h] = o.size.split('x').map(Number);
  const c = o.crop ? `crop=${Math.round(o.crop.w * W0)}:${Math.round(o.crop.h * H0)}:${Math.round(o.crop.x * W0)}:${Math.round(o.crop.y * H0)},` : '';
  return `${c}scale=${w}:${h}:force_original_aspect_ratio=increase:flags=lanczos,crop=${w}:${h}`;
};

// One capture run per recording size, each into its own folder.
// An item with `audio: true` is recorded with the game's sound, in a run of its own.
const keyOf = (i) => `${i.record ?? REC}${i.audio ? '-audio' : ''}`;
const sizes = [...new Set(items.map(keyOf))];
const recorded = new Map();
for (const key of sizes) {
  const size = key.replace('-audio', ''), withAudio = key !== size;
  const dir = join(RAW, key), group = items.filter((i) => keyOf(i) === key);
  // Publishing starts from an empty recording folder, so a capture that dies cannot leave an old render
  // (or its index) to be published and recorded as current.
  if (publishing) rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  // capture.js stops at an item that takes its run down (a throwing action, a dead page), so the items
  // after that one are recorded in a further run. Three runs in a row that record nothing mean capture
  // itself is broken, not three items.
  let pending = group, silent = 0;
  while (pending.length) {
    console.log(`feature-media: recording at ${size}: ${pending.map((i) => i.id).join(', ')}`);
    const started = new Date().toISOString();
    const cap = spawnSync('node', ['scripts/capture.js', '--manifest', MANIFEST, '--only', pending.map((i) => i.id).join(','), '--out', dir, '--size', size, '--fps', String(FPS0), '--no-webm', ...(withAudio ? ['--audio'] : [])], { stdio: 'inherit' });
    const index = existsSync(join(dir, 'index.json')) ? JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8')) : {};
    let last = -1;
    pending.forEach((it, i) => {
      const rec = index.items?.[it.id];
      if (!rec || rec.capturedAt < started) return;
      recorded.set(it.id, { ...rec, dir, size: size.split('x').map(Number) });
      last = i;
    });
    if (cap.status === 0) break;
    console.error(`feature-media: capture.js exited ${cap.status}`);
    silent = last < 0 ? silent + 1 : 0;
    if (silent >= 3) { console.error('feature-media: capture.js recorded nothing three runs in a row; giving up on this group'); break; }
    pending = pending.slice(last + 2);
  }
}

const rows = [];
let failed = 0;
const failedItems = new Set();
for (const it of items) {
  const rec = recorded.get(it.id);
  // A failed item is named and the rest still render (and publish).
  if (!rec || rec.error || rec.errors) { failed++; failedItems.add(it.id); console.log(`FAIL ${it.id}: ${rec ? `the capture did not record it cleanly${rec.error ? `: ${rec.error}` : ''}` : 'capture recorded nothing for it (see its output above)'}`); continue; }
  const dim = rec.size, raw = rec.dir;
  for (const o of it.out ?? []) {
    const dest = join(OUT, o.path);
    mkdirSync(dirname(dest), { recursive: true });
    try {
      if (o.path.endsWith('.webp')) {
        const t = o.from ?? (it.screenshots ?? [0])[0];
        const png = join(raw, `${it.id}-${Number(t).toFixed(1)}s.png`);
        if (!existsSync(png)) throw new Error(`no screenshot at ${t}s (the item's screenshots: ${JSON.stringify(it.screenshots)})`);
        run('ffmpeg', ['-v', 'error', '-y', '-i', png, '-vf', vf(o, dim), '-quality', String(o.quality ?? 82), dest], o.path);
      } else if (o.path.endsWith('.mp4')) {
        const mp4 = rec.file && join(raw, rec.file);
        if (!mp4 || !existsSync(mp4)) throw new Error('the item recorded no clip');
        const from = o.from ?? 0, len = o.seconds ?? (it.seconds - from), fps = o.fps ?? FPS0, x = o.loop === 'none' ? 0 : (o.xfade ?? 0.6);
        const wrap = o.wrap ?? 0;
        if (wrap && (x > 0 || wrap >= len)) throw new Error('wrap needs loop \'none\' and must be shorter than the clip');
        // A seamless loop: the clip's last x seconds are blended into its first x, then the middle follows.
        const graph = x > 0
          ? `[0:v]trim=${from}:${from + len},setpts=PTS-STARTPTS,fps=${fps},${vf(o, dim)},split[a][b];[a]trim=0:${len - x},setpts=PTS-STARTPTS[body];[b]trim=${len - x}:${len},setpts=PTS-STARTPTS[tail];[body]split[h][m];[h]trim=0:${x},setpts=PTS-STARTPTS[head];[m]trim=${x}:${len - x},setpts=PTS-STARTPTS[mid];[tail][head]xfade=transition=fade:duration=${x}:offset=0[joint];[joint][mid]concat=n=2:v=1[v]`
          : wrap
            ? `[0:v]trim=${from}:${from + len},setpts=PTS-STARTPTS,fps=${fps},${vf(o, dim)},split[a][b];[a]trim=${wrap}:${len},setpts=PTS-STARTPTS[late];[b]trim=0:${wrap},setpts=PTS-STARTPTS[early];[late][early]concat=n=2:v=1[v]`
            : `[0:v]trim=${from}:${from + len},setpts=PTS-STARTPTS,fps=${fps},${vf(o, dim)}[v]`;
        // With the game's sound: the same window of the audio track, cut only for a clip that does not loop.
        const sound = it.audio && o.loop === 'none' && !wrap;
        run('ffmpeg', ['-v', 'error', '-y', '-i', mp4, '-filter_complex', sound ? `${graph};[0:a]atrim=${from}:${from + len},asetpts=PTS-STARTPTS[a]` : graph, '-map', '[v]', ...(sound ? ['-map', '[a]', '-c:a', 'aac', '-b:a', '128k'] : ['-an']), '-c:v', 'libx264', '-preset', 'slow', '-crf', String(o.crf ?? 24), '-pix_fmt', 'yuv420p', '-movflags', '+faststart', dest], o.path);
        // A clip that should carry the game's sound must carry it audibly.
        if (sound) {
          const m = spawnSync('ffmpeg', ['-nostats', '-i', dest, '-vn', '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8' }).stderr.match(/Summary[\s\S]*?\bI:\s+(-?[\d.]+) LUFS/);
          if (!m || Number(m[1]) < (o.minLufs ?? -40)) throw new Error(`the clip is silent or nearly so (${m ? `${m[1]} LUFS` : 'no audio stream'})`);
        }
        if (o.webm) run('ffmpeg', ['-v', 'error', '-y', '-i', dest, '-an', '-c:v', 'libvpx-vp9', '-crf', String(o.webmCrf ?? 36), '-b:v', '0', '-row-mt', '1', dest.replace(/\.mp4$/, '.webm')], `${o.path} (webm)`);
        if (o.poster) {
          const p = join(OUT, o.poster); mkdirSync(dirname(p), { recursive: true });
          run('ffmpeg', ['-v', 'error', '-y', '-i', dest, '-frames:v', '1', '-quality', '82', p], o.poster);
        }
      } else throw new Error('the path must end in .webp or .mp4');
      const extra = [o.path.endsWith('.mp4') && o.webm ? o.path.replace(/\.mp4$/, '.webm') : null, o.poster].filter(Boolean);
      for (const p of [o.path, ...extra]) {
        const size = statSync(join(OUT, p)).size;
        const was = compare && existsSync(join(compare, p)) ? statSync(join(compare, p)).size : null;
        rows.push({ item: it.id, path: p, kb: Math.round(size / 1024), wasKb: was == null ? null : Math.round(was / 1024) });
      }
    } catch (e) { failed++; failedItems.add(it.id); console.log(`FAIL ${it.id} -> ${o.path}: ${e.message}`); }
  }
}
// Publish each item that rendered clean, then record its inputs: only a published item counts as up to date.
if (publishing) {
  for (const it of items) {
    if (failedItems.has(it.id)) continue;
    try {
      const stage = join(OUT, '.publish', it.id);
      rmSync(stage, { recursive: true, force: true }); mkdirSync(stage, { recursive: true });
      const outs = (it.out ?? []).filter((o) => /\.(webp|mp4)$/.test(o.path));
      if (!outs.length) throw new Error('no .webp or .mp4 output to publish');
      if (outs.length > 1 && outs.some((o) => !o.publishAs)) throw new Error('several outputs: each needs a publishAs name');
      const files = outs.map((o) => { const f = join(stage, `${o.publishAs ?? it.id}${o.path.slice(o.path.lastIndexOf('.'))}`); copyFileSync(join(OUT, o.path), f); return f; });
      const p = spawnSync(fileURLToPath(new URL('./publish.sh', import.meta.url)), files, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
      if (p.status !== 0) throw new Error(`publish.sh exited ${p.status}`);
      const loaded = recorded.get(it.id)?.requested;
      if (!loaded?.length) console.log(`feature-media: ${it.id} published, but the capture listed no loaded files, so it stays stale`);
      else if (!recordItem('feature-media', it.id, baseOf(it), loaded)) console.log(`feature-media: ${it.id} published, but its inputs could not be recorded`);
      console.log(`published ${it.id}: ${files.map((f) => f.split('/').pop()).join(', ')}`);
    } catch (e) { failed++; failedItems.add(it.id); console.log(`FAIL publish ${it.id}: ${e.message}`); }
  }
  rmSync(join(OUT, '.publish'), { recursive: true, force: true });
}
if (!flags['keep-raw']) rmSync(RAW, { recursive: true, force: true });
if (flags.sheet) {
  const made = rows.map((r) => join(OUT, r.path)).filter((f) => existsSync(f));
  const sheet = join(OUT, 'sheet.png');
  const r = made.length ? spawnSync(process.execPath, [fileURLToPath(new URL('../tools/media-sheet.mjs', import.meta.url)), sheet, '--base', OUT, ...made], { encoding: 'utf8' }) : null;
  console.log(r?.status === 0 ? `\nsheet: ${sheet}` : `\nfeature-media: no sheet (${r ? r.stderr.trim().split('\n')[0] : 'nothing was rendered'})`);
}
console.log(`\n| file | KB |${compare ? ' before KB |' : ''}\n|---|---|${compare ? '---|' : ''}`);
for (const r of rows) console.log(`| ${r.path} | ${r.kb} |${compare ? ` ${r.wasKb ?? 'new'} |` : ''}`);
const tot = rows.reduce((a, r) => a + r.kb, 0), was = rows.reduce((a, r) => a + (r.wasKb ?? 0), 0);
console.log(`\nfeature-media: ${rows.length} file(s), ${tot} KB${compare ? ` (the same paths were ${was} KB)` : ''} in ${OUT}${failed ? `; ${failed} failed` : ''}`);
process.exit(failed ? 1 : 0);
