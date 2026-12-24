// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createGame } from '../../sim/state.js';
import { buildPanel } from './build.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
afterEach(() => { document.body.replaceChildren(); document.head.replaceChildren(); });

// The stylesheets that decide whether the button takes space, in load order.
const css = ['01-base', '02-buttons', '47-inventory'].map((n) => readFileSync(`src/ui/styles/${n}.css`, 'utf8')).join('\n');

function link(options) {
  const style = document.createElement('style');
  style.textContent = css;
  document.head.append(style);
  const state = createGame({ seed: 11, ...options });
  const panel = buildPanel({ getState: () => state, act: vi.fn(() => ({ ok: true })), toast: vi.fn(), sfx: vi.fn(), open: vi.fn() }, { projectId: 'none' });
  const root = document.createElement('div');
  root.className = 'hitl';
  root.append(panel.el);
  document.body.append(root);
  panel.update(state, true);
  return root.querySelector('.inventory-link');
}

describe('The inventory link on Build', () => {
  it('takes no space in a company with no boxed inventory', () => {
    expect(getComputedStyle(link()).display).toBe('none');
  });

  it('shows in a boxed software company', () => {
    expect(getComputedStyle(link({ startEra: 'preinternet' })).display).not.toBe('none');
  });
});
