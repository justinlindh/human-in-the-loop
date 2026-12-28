import { describe, it, expect } from 'vitest';
import { contrast, inkOn } from './companyColor.js';
import { LOGO_COLORS } from './v2content.js';

describe('text on a company color', () => {
  it('reads on every color a company can pick', () => {
    for (const c of LOGO_COLORS) expect(contrast(c, inkOn(c)), c).toBeGreaterThan(3.8);
  });

  it('is white on a dark ground and ink on a light one', () => {
    expect(inkOn('#000000')).toBe('#ffffff');
    expect(inkOn('#ffffff')).toBe('#2a2630');
  });
});
