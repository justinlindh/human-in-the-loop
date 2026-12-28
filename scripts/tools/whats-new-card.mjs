#!/usr/bin/env node
// The What's New card of a build, taken from the site changelog's entries: docs/toolkit/whats-new-card.md.
//
//   node scripts/tools/whats-new-card.mjs [--from <url|dir>] [--out <dir>] [--version <v>] [--released <day>]
//   node scripts/tools/whats-new-card.mjs --check <dir>
//
// Writing never fails a build: an unreachable site, or nothing a player would notice, writes a card with no
// items and says why. There is always a card.json, so the game never asks for a file that is not there
// (public/whats-new/card.json is the empty one a dev server and a plain build have). --check exits 1 on a
// missing card.json, an empty title or line, or a missing picture.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SITE = 'https://humanintheloopgame.com/changelog/';
const WIDTH = 480;
const MIN_ITEMS = 2, MAX_ITEMS = 3;
// Areas a player does not notice as something new.
const QUIET = new Set(['fixes', 'behind the scenes']);
const USAGE = 'usage: node scripts/tools/whats-new-card.mjs [--from <url|dir>] [--out <dir>] [--version <v>] [--released <day>] | --check <dir>';

const text = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');

export function firstSentence(body) {
  const s = text(body);
  // A full stop ends the sentence only before a capital, a quote or a digit, and not after an abbreviation.
  const end = /(?<!\b(?:e\.g|i\.e|vs|etc))[.!?](?=\s+["'A-Z0-9]|$)/.exec(s);
  return end ? s.slice(0, end.index + 1) : s;
}

// The newest day that has entries, with its items a player would notice and that have a picture, in the
// page's order (big things first).
export function pick(entries) {
  const days = (Array.isArray(entries) ? entries : []).filter((d) => text(d?.date) && d.items?.length);
  if (!days.length) return null;
  const id = days.map((d) => text(d.date)).sort().at(-1);
  const items = days.filter((d) => text(d.date) === id).flatMap((d) => d.items)
    .filter((it) => !QUIET.has(text(it?.area).toLowerCase()))
    .map((it) => ({ title: text(it?.title), line: firstSentence(it?.body), src: it?.media?.find((m) => m?.kind === 'image')?.src }))
    .filter((it) => it.title && it.line && typeof it.src === 'string');
  return { id, items };
}

async function read(from, path) {
  if (/^https?:/.test(from)) {
    const url = new URL(path, from.endsWith('/') ? from : `${from}/`);
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`${url} answered ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }
  return readFileSync(resolve(from, path));
}

// The picture at most WIDTH wide, as webp. ImageMagick is `magick` from version 7 and `convert` before it.
function shrink(data) {
  let missing;
  for (const command of ['magick', 'convert']) {
    try {
      const out = execFileSync(command, ['-[0]', '-resize', `${WIDTH}x>`, '-strip', '-quality', '80', 'webp:-'], { input: data, stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 1 << 25, timeout: 30000 });
      if (!isWebp(out)) throw new Error(`${command} wrote no webp`);
      return out;
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
      missing = e;
    }
  }
  throw new Error(`ImageMagick is not installed (${missing.message})`);
}

const isWebp = (b) => b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP';

// The UTC day of the commit being built, as the changelog counts days; '' without git.
export function releaseDay(cwd = fileURLToPath(new URL('.', import.meta.url))) {
  try {
    const seconds = execFileSync('git', ['log', '-1', '--format=%ct'], { cwd, stdio: ['ignore', 'pipe', 'ignore'] });
    return new Date(Number(seconds) * 1000).toISOString().slice(0, 10);
  } catch {
    return '';
  }
}

const written = (card, pictures) => ({ card, files: [...pictures, { name: 'card.json', data: Buffer.from(`${JSON.stringify(card, null, 2)}\n`) }] });

// { card, files: [{ name, data }] } with card.json among the files. With nothing to show, the card has no
// items and the reason is logged.
export async function buildCard({ from = SITE, version = 'dev', released = releaseDay(), log = console.log } = {}) {
  const none = (why) => { log(`whats-new: no card: ${why}`); return written({ version, id: '', items: [] }, []); };
  try {
    const found = pick(JSON.parse(await read(from, 'entries.json')));
    if (!found) return none('the changelog has no entries');
    const items = [], files = [];
    for (const item of found.items) {
      if (items.length === MAX_ITEMS) break;
      const name = `${found.id}-${items.length + 1}.webp`;
      try {
        files.push({ name, data: shrink(await read(from, item.src)) });
      } catch (e) {
        log(`whats-new: left out "${item.title}", no picture: ${e.message.split('\n')[0]}`);
        continue;
      }
      items.push({ title: item.title, line: item.line, image: name });
    }
    if (items.length < MIN_ITEMS) return none(`${found.id} has ${items.length} entr${items.length === 1 ? 'y' : 'ies'} a player would notice with a picture, and a card needs ${MIN_ITEMS}`);
    // A day before the release's own says nothing of this version, so the game names the day instead.
    const older = found.id < released;
    log(`whats-new: card ${found.id}${older ? `, older than the release of ${released}` : ''}: ${items.map((i) => i.title).join(' | ')}`);
    return written({ version, id: found.id, ...(older && { older }), items }, files);
  } catch (e) {
    return none(`${from} could not be read: ${e.message.split('\n')[0]}`);
  }
}

// What is wrong with the card in `dir` (a build's whats-new/, or the build itself). A card with no items is
// not wrong.
export function check(dir) {
  const at = [dir, join(dir, 'whats-new')].find((d) => existsSync(join(d, 'card.json')));
  if (!at) return ['no card.json'];
  let card;
  try { card = JSON.parse(readFileSync(join(at, 'card.json'), 'utf8')); } catch (e) { return [`card.json does not parse: ${e.message}`]; }
  const bad = [];
  if (!Array.isArray(card?.items)) return ['no items list'];
  const items = card.items;
  if (items.length) {
    for (const key of ['version', 'id']) if (!text(card[key])) bad.push(`no ${key}`);
    if (items.length < MIN_ITEMS || items.length > MAX_ITEMS) bad.push(`${items.length} items, not 0, ${MIN_ITEMS} or ${MAX_ITEMS}`);
  }
  items.forEach((item, i) => {
    for (const key of ['title', 'line']) if (!text(item?.[key])) bad.push(`item ${i + 1}: empty ${key}`);
    const image = text(item?.image);
    const file = image && image === basename(image) ? join(at, image) : null;
    if (!file || !existsSync(file) || !isWebp(readFileSync(file))) bad.push(`item ${i + 1}: missing picture ${image || '(none named)'}`);
  });
  return bad;
}

// Vite plugin: puts the card in the build's whats-new/ when HITL_WHATS_NEW is set (1 for the live
// changelog, or a URL or directory holding entries.json). It emits assets, so the offline set holds them.
export function whatsNew({ version, from = process.env.HITL_WHATS_NEW } = {}) {
  return {
    name: 'hitl-whats-new',
    apply: 'build',
    async generateBundle() {
      if (!from) return;
      const built = await buildCard({ from: from === '1' ? SITE : from, version });
      for (const f of built.files) this.emitFile({ type: 'asset', fileName: `whats-new/${f.name}`, source: f.data });
    },
  };
}

async function main(argv) {
  const o = { from: SITE, out: 'dist/whats-new', version: 'dev', released: releaseDay(), check: null };
  if (argv.includes('--help') || argv.includes('-h')) { console.log(USAGE); return 0; }
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i].replace(/^--/, '');
    if (!argv[i].startsWith('--') || !(key in o) || argv[i + 1] === undefined) { console.error(`whats-new: bad argument "${argv[i]}"\n${USAGE}`); return 2; }
    o[key] = argv[i + 1];
  }
  if (o.check) {
    if (!existsSync(o.check)) { console.error(`whats-new: no such directory: ${o.check}`); return 2; }
    const bad = check(o.check);
    for (const b of bad) console.error(`whats-new: ${b}`);
    if (!bad.length) console.log('whats-new: check passed');
    return bad.length ? 1 : 0;
  }
  const built = await buildCard({ from: o.from, version: o.version, released: o.released });
  mkdirSync(o.out, { recursive: true });
  for (const f of built.files) writeFileSync(join(o.out, f.name), f.data);
  return 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
