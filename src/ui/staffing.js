// How many are on maintenance or support, and how many the work needs. Read from state; nothing here changes it.
import { capacityOf } from './content.js';
import { needsSignals } from '../sim/needs.js';
import { maintenanceNeed, shortOf, supportLoad } from '../sim/products.js';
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

function supportNote(s) {
  const { have, need, supporters, peopleHours } = supportLoad(s);
  if (!(need > 0)) return '';
  const on = supporters.length;
  if (have / need >= 0.995) return on ? `${on} on it, enough` : '';
  const covered = `${Math.round((have / need) * 100)}% covered`;
  const lost = 'customers are leaving';
  if (!on) return `nobody on it, ${covered}, ${lost}`;
  return peopleHours > 0 ? `${on} of ${on + Math.ceil((need - have) / (peopleHours / on))}, ${covered}, ${lost}` : `${covered}, ${lost}`;
}

function maintenanceNote(s) {
  const on = onUpkeep(s);
  if (!on) return needsSignals(s).noMaintenance ? 'nobody on it' : '';
  // Not the warning's check: somebody just moved off shows here before a week has run.
  const short = shortNow(s);
  if (!short) return `${on} on it, enough`;
  return short === Infinity ? `${on} on it, not enough` : `${on} of ${on + short}`;
}

// The count to show beside a job: '1 of 2' where more are needed. Empty for any other job, and where there is
// no work of that kind yet.
export const staffingNote = (s, type) => (type === 'maintenance' ? maintenanceNote(s) : type === 'support' ? supportNote(s) : '');
