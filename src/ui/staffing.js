// Whether maintenance is short of people, for the needs list. Read from state; nothing here changes it.
import { capacityOf } from './content.js';
import { worthOf } from './jobWorth.js';
import { maintenanceNeed, shortOf } from '../sim/products.js';
import { planWork } from '../sim/work.js';

const onUpkeep = (s) => s.staff.filter((p) => p.assignment?.type === 'maintenance' && p.mood !== 'away').length;

// How many more people maintenance needs as the team stands, by the same count the People menu shows. Infinity
// where no head count would tell. With nobody on it, its own row says so.
function shortNow(s) {
  const cover = planWork(s).maintenance;
  if (!onUpkeep(s) || !(shortOf(cover, maintenanceNeed(s)) > 0.05)) return 0;
  if (!(cover > 0)) return Infinity;
  const w = worthOf(s, 'maintenance');
  if (!w || w.enough) return 0;
  return w.need ? w.need - w.have : Infinity;
}

// What the needs list warns about: short as the team stands, and the week just run fell short too.
export const upkeepShort = (s) => ((s.ops?.maintenanceShortfall ?? 0) > 0.05 ? shortNow(s) : 0);

// Whether that many more is more than the office has room for, so a head count is not the advice to give.
export const upkeepBeyond = (s, short) => short > Math.max(1, capacityOf(s) - onUpkeep(s));
