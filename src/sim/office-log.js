// The log of what the office decided without the player (state.officeLog): events that settled themselves, Yak
// questions and letters the player saw and left, and copies ops ordered. Writing an entry draws no randomness,
// takes no id from the game's counter and emits nothing, so a game plays the same with or without the log.
import { B } from './balance.js';
import { choiceParts, part, changesNothing } from './choice-effects.js';

// What an entry says was chosen when a post or a letter with no default of its own got no answer.
export const NO_ANSWER = 'Nobody answered';

const payroll = (state) => state.staff.reduce((a, p) => a + p.salary, 0);
// What a gamble's result is measured in: [key, label, unit, read, goodWhen].
const MEASURES = [
  ['cash', 'Cash', 'cash', (s) => s.cash],
  ['payroll', 'Payroll', 'cashPerWeek', payroll, 'down'],
  ['brand', 'Brand', 'points', (s) => s.brand],
];

function add(state, entry) {
  const log = (state.officeLog ??= []);
  const last = log.at(-1);
  log.push({ id: `ol${last ? Number(last.id.slice(2)) + 1 : 1}`, week: state.week, ...entry });
  log.splice(0, Math.max(0, log.length - B.officeLog.kept));
}

const known = (state, id) => (state.staff.some((p) => p.id === id) || state.products.some((p) => p.id === id) ? id : null);

// Call just before the office's choice is applied, and call what it returns just after. `on`, `source`, `vars`
// and `grants` say what the choice does, as choiceParts reads them. A gamble's vague parts give way to what
// cash, payroll and brand really did. A choice that changed nothing leaves no entry.
export function noteDecision(state, { how, eventId = null, subjectId = null, title, choice, on, source, vars = null, grants = null }) {
  const parts = choiceParts(state, { choice: grants, on, source, vars });
  const about = known(state, subjectId);
  const before = MEASURES.map(([, , , read]) => read(state));
  return () => {
    const rolled = (p) => p.vague && !p.inWeeks;
    let real = parts;
    if (parts.some(rolled)) {
      const measured = MEASURES.map(([key, label, unit, read, goodWhen], i) => part(key, label, { amount: read(state) - before[i], unit, goodWhen }))
        .filter((p) => Math.abs(p.amount) >= (p.unit === 'points' ? 0.005 : 0.5));
      real = [...measured, ...parts.filter((p) => !rolled(p) && (p.inWeeks || !MEASURES.some(([key]) => key === p.key)))];
    }
    if (real.every(changesNothing)) return;
    add(state, { by: 'office', how, eventId, subjectId: about, title, choice, parts: real });
  };
}

// Copies ops ordered when the player had not.
export function noteOpsOrder(state, product, { units, cost }, soldOut) {
  add(state, { by: 'ops', how: 'settled', eventId: null, subjectId: product.id,
    title: soldOut ? `${product.name} sold out` : `${product.name} had no copies`,
    choice: `Order ${units.toLocaleString('en-US')} copies`,
    parts: [part('cash', 'Cash', { amount: -cost, unit: 'cash' }),
      part('copies', 'Copies', { amount: units, unit: 'count', who: 'product', whoIds: [product.id], inWeeks: B.preinternet.leadWeeks })] });
}
