import { execFileSync } from 'node:child_process';
import { expect, it } from 'vitest';
import LEFT from './printer-left.js';
import { PRINTER_PARTS } from './printer.js';

// The wreck nobody saw made is what the game's own blows leave: a change to the model, the parts list or
// the blows needs `node blender/props/printer-left.mjs`.
it('has the wreck the same blows would leave, with every part near', () => {
  expect(Object.keys(LEFT).sort()).toEqual(Object.keys(PRINTER_PARTS).sort());
  expect(execFileSync('node', ['blender/props/printer-left.mjs', '--check'], { encoding: 'utf8' })).toMatch(/up to date/);
}, 60000);
