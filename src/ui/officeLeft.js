// What a move or an expansion leaves to live on, said only when it is little: the cash after the price
// covers fewer weeks of costs than the CFO's first runway warning.
import { B } from '../sim/balance.js';
import { weeklyCosts } from '../sim/economy.js';

// s: the state now. after: the same company once it has moved, for its costs. Returns null when
// enough is left, else the cash left and "about 5 weeks of costs".
export function leftAfter(s, after, price) {
  const costs = Object.values(weeklyCosts(after)).reduce((a, v) => a + v, 0);
  const left = s.cash - price;
  if (!(costs > 0) || left < 0 || left / costs >= B.advisor.runwayWeeks[0]) return null;
  const n = Math.floor(left / costs);
  const weeks = n === 0 ? 'less than a week of costs' : `about ${n} week${n === 1 ? '' : 's'} of costs`;
  return { left, weeks };
}
