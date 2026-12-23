// Measures where every looping asset wraps, in both delivery formats, as the game plays it.
//   node src/audio/loop-seams.mjs [name filter]
// Needs ffmpeg on the path. Exits 1 when a loop fails.

import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { loopSamples, smoothSeam } from './seam.js';

const run = promisify(execFile);
const root = fileURLToPath(new URL('../..', import.meta.url));
const assets = JSON.parse(readFileSync(`${root}/src/audio/assets.json`, 'utf8'));
const RATE = assets.sampleRate ?? 48000;

export const BARS = {
  extra: 1,      // frames a decode may differ from loopEnd: more is encoder padding left in
  step: 0.02,    // a wrap step this small passes outright
  ratio: 1.5,    // otherwise it may be this many times the largest step around the seam
};

export function loopEntries(node = assets, out = []) {
  if (Array.isArray(node)) for (const v of node) loopEntries(v, out);
  else if (node && typeof node === 'object') {
    if (node.loopEnd) out.push(node);
    else for (const v of Object.values(node)) loopEntries(v, out);
  }
  return out;
}

async function decode(file) {
  const { stdout } = await run('ffmpeg', ['-nostdin', '-v', 'error', '-i', file, '-f', 'f32le', '-ar', String(RATE), '-ac', '2', '-'],
    { encoding: 'buffer', maxBuffer: 2 ** 29 });
  const all = new Float32Array(stdout.buffer, stdout.byteOffset, stdout.length / 4);
  const length = all.length / 2;
  const ch = [new Float32Array(length), new Float32Array(length)];
  for (let i = 0; i < length; i++) { ch[0][i] = all[2 * i]; ch[1][i] = all[2 * i + 1]; }
  return { length, sampleRate: RATE, numberOfChannels: 2, getChannelData: (c) => ch[c] };
}

// The step across the wrap and the largest step within 5 ms on either side of it.
function seam(buf, start, end) {
  const near = Math.min(Math.round(RATE * 0.005), end - start - 1);
  let step = 0, around = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const x = buf.getChannelData(c);
    step = Math.max(step, Math.abs(x[start] - x[end - 1]));
    for (let i = 0; i < near; i++) {
      around = Math.max(around, Math.abs(x[start + i + 1] - x[start + i]), Math.abs(x[end - 1 - i] - x[end - 2 - i]));
    }
  }
  return { step, around };
}

export async function measure(entry, format, { smooth = true } = {}) {
  const file = entry.file.replace(/\.ogg$/, `.${format}`);
  const buf = await decode(`${root}/public/audio/${file}`);
  const [start, end] = loopSamples(entry, buf, RATE);
  const extra = buf.length - Math.round(entry.loopEnd);
  const raw = seam(buf, start, end).step;
  if (smooth) smoothSeam(buf, start, end);
  const { step, around } = seam(buf, start, end);
  const fails = [];
  if (Math.abs(extra) > BARS.extra) fails.push(`decodes ${extra} frames off its loop end`);
  if (step > Math.max(BARS.step, BARS.ratio * around)) fails.push(`wraps with a step of ${step.toFixed(3)}`);
  return { file, extra, raw, step, around, fails };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const want = process.argv[2] ?? '';
  const entries = loopEntries().filter((e) => e.file.includes(want));
  if (!entries.length) { console.error(`no loop matches "${want}"`); process.exit(2); }
  let failed = 0;
  for (const entry of entries) {
    for (const format of ['ogg', 'm4a']) {
      const r = await measure(entry, format);
      if (r.fails.length) failed++;
      console.log(`${r.fails.length ? 'FAIL' : 'ok  '} ${r.file}  in file ${r.raw.toFixed(3)}  played ${r.step.toFixed(3)}  around ${r.around.toFixed(3)}${r.fails.length ? `  ${r.fails.join('; ')}` : ''}`);
    }
  }
  console.log(`${entries.length} loops, ${failed} failures`);
  process.exit(failed ? 1 : 0);
}
