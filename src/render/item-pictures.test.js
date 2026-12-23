import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ITEMS } from '../data/items.js';

const ROOT = resolve(__dirname, '../..');
const run = (...args) => spawnSync(process.execPath, ['blender/icons/items.mjs', ...args], { cwd: ROOT, encoding: 'utf8', timeout: 170000 });
// The banner server borrows the server rack's picture (src/ui/icons.js).
const BORROWS = ['dotcom_banner'];

describe('furniture pictures', () => {
  it('has one for every shop item, sharp at twice the size it is shown', () => {
    for (const id of Object.keys(ITEMS)) if (!BORROWS.includes(id)) {
      const file = resolve(ROOT, `public/icons/items/${id}.webp`);
      expect(existsSync(file), `${id}.webp: node blender/icons/items.mjs --only ${id}`).toBe(true);
      const b = readFileSync(file);
      expect(b.toString('latin1', 8, 16), id).toBe('WEBPVP8X');
      expect([b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1], id).toEqual([128, 128]);
    }
  });
  it('shows each item as the game builds it now', () => {
    const r = run('--check');
    expect(r.status, r.stderr).toBe(0);
  }, 180000);
  it('refuses an item it has no picture for', () => {
    const r = run('--only', 'desk,throne');
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('no picture is defined for throne');
  });
});
