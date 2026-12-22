import { expect, it } from 'vitest';
import { overflows } from './topbarFit.js';

const row = { widths: [100, 0, 80, 300], companyWidth: 200, companyMin: 150, gap: 8, available: 660 };

it('counts the company tile at its narrowest, hidden tiles not at all, and every gap', () => {
  // 480 of tiles, 150 of company and four gaps of 8.
  expect(overflows({ ...row, available: 662 })).toBe(false);
  expect(overflows(row)).toBe(true);
});

it('keeps one row when a short company tile needs less than its narrowest width', () => {
  expect(overflows({ ...row, companyWidth: 100 })).toBe(false);
});
