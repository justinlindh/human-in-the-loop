// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from 'vitest';
import { B } from './content.js';
import { clampSpeed, oneSpeed } from './speeds.js';

const was = B.pace.enabled;
afterEach(() => { B.pace.enabled = was; });

describe('speeds', () => {
  it('keeps every speed without the calmer pace', () => {
    B.pace.enabled = false;
    expect(oneSpeed()).toBe(false);
    expect([0, 1, 2, 4].map(clampSpeed)).toEqual([0, 1, 2, 4]);
  });

  it('has one running speed and a pause at the calmer pace', () => {
    B.pace.enabled = true;
    expect([0, 1, 2, 4].map(clampSpeed)).toEqual([0, 1, 1, 1]);
  });
});
