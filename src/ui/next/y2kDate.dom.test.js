// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { createY2kDate } from './y2kDate.js';
import { createGame } from '../../sim/index.js';
import { calendarDate } from '../dom.js';

const moment = (detail) => window.dispatchEvent(new CustomEvent('hitl:moment', { detail: { id: 'y2k-1', key: 'y2k_rollover', ...detail } }));

// A dot-com company in the week the countdown plays: already in 2000, the countdown recorded as 1999's last week.
function countdown() {
  const s = createGame({ seed: 1, startEra: 'dotcom' });
  while (calendarDate(s).year < 2000) s.week++;
  s.flags.y2k = { stage: 'rollover', rolloverWeek: s.week - 1 };
  return s;
}

describe('the date during the millennium countdown', () => {
  it('stays on 1999 until the countdown reaches midnight', () => {
    const s = countdown();
    const date = createY2kDate(() => s);
    expect(date(s).year).toBe(1999);
    moment({ phase: 'beat', beat: 'countdown' });
    moment({ phase: 'end', key: 'printer_jam' });
    expect(date(s).year).toBe(1999);
    moment({ phase: 'beat', beat: 'nothing' });
    expect(date(s).year).toBe(2000);
  });

  it('switches when the scene is skipped, and starts over for a loaded company', () => {
    let s = countdown();
    const date = createY2kDate(() => s);
    moment({ phase: 'end' });
    expect(date(s).year).toBe(2000);
    s = JSON.parse(JSON.stringify(s));
    expect(date(s).year).toBe(1999);
  });

  it('is the ordinary date once the countdown is over', () => {
    const s = countdown();
    s.flags.y2k.stage = 'after';
    expect(createY2kDate(() => s)(s).year).toBe(2000);
  });
});
