// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { YAK_LEVELS, yakLevel, normalizeYak } from './settings.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
beforeEach(() => localStorage.clear());
afterEach(() => localStorage.clear());

it('has On and Off, and any other stored level reads as On', () => {
  expect(YAK_LEVELS.map((l) => l.label)).toEqual(['On', 'Off']);
  expect(YAK_LEVELS[0].tip).toMatch(/chatter shows but never counts/);
  expect(yakLevel()).toBe('important');
  expect(normalizeYak('all')).toBe('important');
  expect(normalizeYak('important')).toBe('important');
  expect(normalizeYak('off')).toBe('off');
  localStorage.setItem('hitl.settings', JSON.stringify({ yakLevel: 'all' }));
  expect(yakLevel()).toBe('important');
});
