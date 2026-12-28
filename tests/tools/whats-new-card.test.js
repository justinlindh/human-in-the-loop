import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildCard, check, firstSentence, pick, whatsNew } from '../../scripts/tools/whats-new-card.mjs';
import { makeTemp } from '../../scripts/tools/tmp.mjs';

const TOOL = resolve(__dirname, '../../scripts/tools/whats-new-card.mjs');
let dir, site;

const item = (title, more = {}) => ({ area: 'Office', title, body: `${title} is new. And a second sentence.`, media: [{ kind: 'video', src: 'media/a.mp4' }, { kind: 'image', src: 'media/a.png' }], ...more });
const feed = (from, days) => { mkdirSync(join(from, 'media'), { recursive: true }); writeFileSync(join(from, 'entries.json'), JSON.stringify(days)); };
const run = (...args) => spawnSync(process.execPath, [TOOL, ...args], { encoding: 'utf8' });
const EMPTY = (version) => ({ version, id: '', items: [] });
// Making a picture small needs ImageMagick, which a hosted runner may not have: those cases run where it is
// (the release suite, and whats-new.yml on a hosted runner, which installs it and sets HITL_NEED_MAGICK so
// a missing one fails), and the rest everywhere.
const MAGICK = ['magick', 'convert'].find((c) => !spawnSync(c, ['-version']).error) ?? (process.env.HITL_NEED_MAGICK ? 'magick' : undefined);

beforeAll(() => {
  dir = makeTemp('whats-new-test-');
  site = join(dir, 'site');
  feed(site, [
    { date: '2030-01-02', items: [item('Older')] },
    { date: '2030-01-03', items: [item('Fix', { area: 'Fixes' }), item('One'), item('No picture', { media: [] }), item('Gone', { media: [{ kind: 'image', src: 'media/gone.png' }] }), item('Two'), item('Three'), item('Four')] },
  ]);
  if (MAGICK) execFileSync(MAGICK, ['-size', '960x600', 'xc:red', join(site, 'media/a.png')]);
  else writeFileSync(join(site, 'media/a.png'), 'not resized here');
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('the entries a card takes', () => {
  it('takes the newest day, skipping quiet areas and entries with no picture', () => {
    const found = pick(JSON.parse(readFileSync(join(site, 'entries.json'), 'utf8')));
    expect(found.id).toBe('2030-01-03');
    expect(found.items.map((i) => i.title)).toEqual(['One', 'Gone', 'Two', 'Three', 'Four']);
  });
  it('keeps the first sentence only', () => {
    expect(firstSentence('Cards, e.g. the loan one, show $1.5K now. More.')).toBe('Cards, e.g. the loan one, show $1.5K now.');
    expect(firstSentence('No full stop')).toBe('No full stop');
  });
});

describe.skipIf(!MAGICK)('the card built with ImageMagick', () => {
  it('has three items with small pictures beside it, and passes its check', async () => {
    const out = join(dir, 'out');
    const log = [];
    const r = run('--from', site, '--out', out, '--version', 'v1.2.3');
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain('left out "Gone", no picture');
    const card = JSON.parse(readFileSync(join(out, 'card.json'), 'utf8'));
    expect(card).toMatchObject({ version: 'v1.2.3', id: '2030-01-03' });
    expect(card.items).toEqual(['One', 'Two', 'Three'].map((title, i) => ({ title, line: `${title} is new.`, image: `2030-01-03-${i + 1}.webp` })));
    expect(check(out)).toEqual([]);
    expect(readFileSync(join(out, card.items[0].image)).length).toBeGreaterThan(20);
    expect(run('--check', out).status, log.join()).toBe(0);
  }, 60000);

  it('is marked older while the newest day is before the release, and not once that day is there', async () => {
    const card = async (released) => (await buildCard({ from: site, version: 'v2', released, log: () => {} })).card;
    expect(await card('2030-01-04')).toMatchObject({ version: 'v2', id: '2030-01-03', older: true });
    expect(await card('2030-01-03')).not.toHaveProperty('older');
    expect(await card('')).not.toHaveProperty('older');
  }, 60000);

  it('is not written for an unreachable site, a broken file or one noticeable entry, and the run still succeeds', async () => {
    const one = join(dir, 'one');
    feed(one, [{ date: '2030-02-01', items: [item('Only', { media: [{ kind: 'image', src: join(site, 'media/a.png') }] })] }]);
    const broken = join(dir, 'broken');
    mkdirSync(broken);
    writeFileSync(join(broken, 'entries.json'), 'not json');
    for (const [from, why] of [[join(dir, 'nowhere'), 'could not be read'], ['http://127.0.0.1:1/changelog/', 'could not be read'], [broken, 'could not be read'], [one, 'a card needs 2']]) {
      const log = [];
      expect((await buildCard({ from, version: 'v1', log: (l) => log.push(l) })).card).toEqual(EMPTY('v1'));
      expect(log.join('\n')).toContain(why);
      const out = join(dir, 'none');
      expect(run('--from', from, '--out', out, '--version', 'v1').status).toBe(0);
      expect(JSON.parse(readFileSync(join(out, 'card.json'), 'utf8'))).toEqual(EMPTY('v1'));
      expect(check(out)).toEqual([]);
    }
  }, 60000);
});

describe('the card without ImageMagick', () => {
  it('has no items, and the run still succeeds and says why', () => {
    const out = join(dir, 'bare');
    const r = spawnSync(process.execPath, [TOOL, '--from', site, '--out', out], { encoding: 'utf8', env: { ...process.env, PATH: '' } });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain('ImageMagick is not installed');
    expect(r.stdout).toContain('no card');
    expect(JSON.parse(readFileSync(join(out, 'card.json'), 'utf8'))).toEqual(EMPTY('dev'));
  }, 60000);
});

describe('the check', () => {
  it('passes a whole card and fails one with an empty title or line, or a missing picture', () => {
    const good = join(dir, 'good');
    mkdirSync(good);
    const card = { version: 'v1', id: '2030-01-03', items: ['a', 'b', 'c'].map((n) => ({ title: n, line: `${n}.`, image: `${n}.webp` })) };
    for (const i of card.items) writeFileSync(join(good, i.image), Buffer.from('RIFF\0\0\0\0WEBPVP8 '));
    writeFileSync(join(good, 'card.json'), JSON.stringify(card));
    expect(run('--check', good).status).toBe(0);
    const spoiled = (name, change) => {
      const at = join(dir, name);
      mkdirSync(at);
      for (const f of readdirSync(good)) copyFileSync(join(good, f), join(at, f));
      const copy = structuredClone(card);
      change(copy, at);
      writeFileSync(join(at, 'card.json'), JSON.stringify(copy));
      return run('--check', at);
    };
    for (const [name, change, why] of [
      ['title', (c) => { c.items[0].title = ' '; }, 'item 1: empty title'],
      ['line', (c) => { delete c.items[1].line; }, 'item 2: empty line'],
      ['picture', (c, at) => rmSync(join(at, c.items[2].image)), 'item 3: missing picture'],
      ['count', (c) => { c.items = c.items.slice(0, 1); }, '1 items'],
    ]) {
      const r = spoiled(name, change);
      expect(r.status, name).toBe(1);
      expect(r.stderr).toContain(why);
    }
  }, 60000);

  it('passes the empty card every build ships, and fails a build with no card.json', () => {
    const shipped = resolve(__dirname, '../../public/whats-new');
    expect(JSON.parse(readFileSync(join(shipped, 'card.json'), 'utf8')).items).toEqual([]);
    expect(run('--check', shipped).status).toBe(0);
    const bare = join(dir, 'no-file');
    mkdirSync(bare);
    expect(run('--check', bare).stderr).toContain('no card.json');
  });

  it('exits 2 on a bad argument', () => {
    expect(run('--sideways').status).toBe(2);
    expect(run('--check', join(dir, 'nowhere')).status).toBe(2);
  });
});

describe.skipIf(!MAGICK)('the vite plugin', () => {
  it('emits the card as build assets when asked, and nothing otherwise', async () => {
    const emitted = async (from) => {
      const files = [];
      await whatsNew({ version: 'v1', from }).generateBundle.call({ emitFile: (f) => files.push(f.fileName) });
      return files;
    };
    expect(await emitted(undefined)).toEqual([]);
    expect(await emitted(site)).toEqual(['whats-new/2030-01-03-1.webp', 'whats-new/2030-01-03-2.webp', 'whats-new/2030-01-03-3.webp', 'whats-new/card.json']);
  }, 60000);
});
