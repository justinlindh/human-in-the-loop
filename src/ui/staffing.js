// Whether maintenance is short of people, for the needs list. Read from state; nothing here changes it.
import { capacityOf } from './content.js';
import { maintenanceNeed, shortOf } from '../sim/products.js';
import { planWork } from '../sim/work.js';

const onUpkeep = (s) => s.staff.filter((p) => p.assignment?.type === 'maintenance' && p.mood !== 'away').length;

// How many more people maintenance needs as the team stands: what is missing, in units of what one person on
// it covers now. Infinity where the people on it cover nothing, so no head count would tell. With nobody on it,
// its own row says so.
function shortNow(s) {
  const on = onUpkeep(s);
  if (!on) return 0;
  const need = maintenanceNeed(s);
  const cover = planWork(s).maintenance;
  if (!(shortOf(cover, need) > 0.05)) return 0;
  return cover > 0 ? Math.max(1, Math.ceil((on * (need - cover)) / cover)) : Infinity;
}

// What the needs list warns about: short as the team stands, and the week just run fell short too.
export const upkeepShort = (s) => ((s.ops?.maintenanceShortfall ?? 0) > 0.05 ? shortNow(s) : 0);

// Whether that many more is more than the office has room for, so a head count is not the advice to give.
export const upkeepBeyond = (s, short) => short > Math.max(1, capacityOf(s) - onUpkeep(s));
