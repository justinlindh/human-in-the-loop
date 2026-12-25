import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ANGLES } from '../data/angles.js';
import { CATEGORIES } from '../data/categories.js';
import { EARLY_ORDER } from '../data/early-eras.js';
import { ERA_IDS } from '../data/eras.js';
import { ITEMS } from '../data/items.js';
import { MODELS } from '../data/models.js';
import { periodCopy } from '../data/period-content.js';
import { PRESS } from '../data/press.js';
import { RESEARCH } from '../data/research.js';
import { TRAINING } from '../data/training.js';
import { EMOTES } from './emotes.js';

const ROOT = resolve(__dirname, '../..');
const run = (...args) => spawnSync(process.execPath, ['blender/icons/items.mjs', ...args], { cwd: ROOT, encoding: 'utf8', timeout: 170000 });
// The banner server borrows the server rack's picture (src/ui/icons.js).
const BORROWS = ['dotcom_banner'];

function sharp(dir, id, px = 128) {
  const file = resolve(ROOT, `public/icons/${dir}/${id}.webp`);
  expect(existsSync(file), `${id}.webp: node blender/icons/items.mjs --only ${id}`).toBe(true);
  const b = readFileSync(file);
  expect(b.toString('latin1', 8, 16), id).toBe('WEBPVP8X');
  expect([b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1], id).toEqual([px, px]);
}

describe('interface pictures', () => {
  it('has one for every shop item, sharp at twice the size it is shown', () => {
    for (const id of Object.keys(ITEMS)) if (!BORROWS.includes(id)) sharp('items', id);
  });
  it('has one for every product category, research tool, training option, product size and era', () => {
    const kinds = { cat: Object.keys(CATEGORIES), research: Object.keys(RESEARCH), train: Object.keys(TRAINING), size: ['small', 'medium', 'large'], era: [...EARLY_ORDER, ...ERA_IDS] };
    const wanted = Object.entries(kinds).flatMap(([kind, ids]) => ids.map((id) => `${kind}.${id}`));
    expect(wanted.length).toBeGreaterThan(20);
    const listed = JSON.parse(readFileSync(resolve(ROOT, 'public/icons/topics/manifest.json'), 'utf8'));
    for (const id of wanted) { sharp('topics', id, id.startsWith('era.') ? 256 : 128); expect(listed[id]?.file, id).toBe(`topics/${id}.webp`); }
  });
  it('has one for every mark above a head, which the interface does not list', () => {
    const listed = JSON.parse(readFileSync(resolve(ROOT, 'public/icons/topics/manifest.json'), 'utf8'));
    for (const kind of EMOTES) { sharp('topics', `mark.${kind}`, 256); expect(listed[`mark.${kind}`], kind).toBeUndefined(); }
  });
  it('has one for every review outlet, in every era', () => {
    const names = new Set([...EARLY_ORDER, ...ERA_IDS].flatMap((id) => PRESS.map((row) => periodCopy({ era: { id } }, 'press', row).name)));
    expect(names.size).toBeGreaterThan(PRESS.length);
    // The picture is named after the outlet, without its "The": press.vergence.
    for (const name of names) sharp('topics', `press.${name.toLowerCase().replace(/^the /, '').replace(/[^a-z]/g, '')}`);
  });
  it('has one for every product approach and AI vendor', () => {
    for (const id of Object.keys(ANGLES)) sharp('topics', `angle.${id}`);
    for (const id of Object.keys(MODELS)) sharp('topics', `model.${id}`);
  });
  it('has one for everyone a product can be for', () => {
    const listed = JSON.parse(readFileSync(resolve(ROOT, 'public/icons/topics/manifest.json'), 'utf8'));
    for (const id of ['audience.everybody', 'audience.fans', 'audience.companies']) { sharp('topics', id); expect(listed[id]?.file, id).toBe(`topics/${id}.webp`); }
  });
  it('has one for every stage of what the company is for', () => {
    const listed = JSON.parse(readFileSync(resolve(ROOT, 'public/icons/topics/manifest.json'), 'utf8'));
    for (const id of ['craft', 'people', 'trust', 'growth']) for (const stage of [1, 2, 3]) {
      const name = `ambition.${id}.${stage}`;
      sharp('topics', name, 256);
      expect(listed[name]?.file, name).toBe(`topics/${name}.webp`);
    }
  });
  it('has a face for every mood the staff table can show', () => {
    for (const mood of ['ok', 'coasting', 'burnout', 'away']) sharp('topics', `mood.${mood}`);
  });
  it('shows each thing as it is built now', () => {
    const r = run('--check');
    expect(r.status, r.stderr).toBe(0);
  }, 180000);
  it('refuses an item it has no picture for', () => {
    const r = run('--only', 'desk,throne');
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('no picture is defined for throne');
  });
});
