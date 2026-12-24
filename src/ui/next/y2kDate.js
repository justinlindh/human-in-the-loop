import { calendarDate } from '../dom.js';

// The date for the top bar. The new year's week is already the state's week while the office is still
// counting down to it, so the old year's last week stays up until the countdown reaches midnight.
export function createY2kDate(getState) {
  // Kept by the state's own countdown record, so a loaded company starts before midnight.
  const struck = new WeakSet();
  addEventListener('hitl:moment', (e) => {
    const d = e.detail ?? {};
    if (d.key !== 'y2k_rollover' || !(d.phase === 'end' || (d.phase === 'beat' && d.beat === 'nothing'))) return;
    const f = getState()?.flags?.y2k;
    if (f) struck.add(f);
  });
  return (s) => {
    const f = s.flags?.y2k;
    return f?.stage === 'rollover' && !struck.has(f) ? calendarDate(s, f.rolloverWeek) : calendarDate(s);
  };
}
