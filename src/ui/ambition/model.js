// What the ambition screens show, made from the sim's ambitionStatus. The sim names the steps, their
// targets and pay; this only puts them into words.
import * as sim from '../../sim/index.js';
import { calendarWeek, dateOf } from '../../sim/util.js';
import { fmtMoney } from '../dom.js';
import { B } from '../../sim/balance.js';
import { AMBITION_LINES, STAGES } from './copy.js';

export const ORDER = ['craft', 'people', 'trust', 'growth'];
export const ambitionIds = () => sim.AMBITIONS ?? ORDER;
export const statusOf = (s, id) => sim.ambitionStatus?.(s, id) ?? null;
export const pickedStatus = (s) => (s.ambition ? statusOf(s) : null);
export const LOST_WORK = 'Won\'t count for your ambition: agents did too much of it';

const n = (v) => v.toLocaleString('en-US');
const amount = (step, v) => (step.unit === 'score' ? v.toFixed(1) : n(v));

// A step whose number depends on what the company has when it begins says its rule until then.
const rowName = (step) => (step.target === null ? step.rule : step.name);

export function stepProgress(status, step) {
  if (step.week != null) return step.paid > 0 ? `Done. Paid ${fmtMoney(step.paid)}` : 'Done';
  const waits = step.waits ?? status.waits;
  if (waits) return waits;
  if (step.target === null) return '';
  return `${amount(step, step.have)} of ${amount(step, step.target)}${step.unit === 'weeks' ? ' weeks' : ''}`;
}

// The card's answers, one for each choice of the question. `now` is what agreeing does at once.
export function cardModel(s, d, now) {
  const all = ambitionIds().map((id) => statusOf(s, id));
  if (all.length !== d.choices.length || all.some((x) => !x)) return null;
  const [first] = all;
  return {
    pay: `about ${fmtMoney(first.pays)}`,
    bonus: `score +${first.bonus}%`,
    waits: first.waits,
    ambitions: all.map((st, i) => ({
      id: st.id, name: st.name, purpose: d.choices[i].hint, today: st.today, note: st.note, now: now[i],
      steps: st.steps.map((x) => ({ name: rowName(x), rule: x.rule, locked: x.waits })),
    })),
  };
}

const nameOf = (s, ids) => ids.map((id) => s.products.find((p) => p.id === id)?.name ?? s.projects.find((p) => p.id === id)?.name).filter(Boolean);

// Everything a change of mind to `to` takes away. Purpose falls to the new answer's starting value if higher.
export function changeCost(s, status, to) {
  const now = Math.round(s.purpose?.value ?? 0);
  const start = B.purposeStart?.[to] ?? now;
  return [
    'All three steps restart at zero. A step already paid never pays again.',
    status.stage > 0 && !status.noRoom ? 'The thing in the office goes.' : null,
    start < now ? `Purpose drops from ${now} to ${start}.` : null,
  ].filter(Boolean).join(' ');
}

export function reportModel(s, status, retire) {
  const next = status.next == null ? null : status.steps[status.next];
  const lost = nameOf(s, status.wontCount);
  const d = status.change.week == null ? null : dateOf(calendarWeek(s, status.change.week));
  return {
    id: status.id,
    name: status.name,
    steps: status.steps.map((step) => ({
      id: step.key, name: rowName(step), met: step.week != null,
      now: `${stepProgress(status, step)}${step.week == null && !step.pays ? ' · already paid' : ''}`,
    })),
    rule: next?.rule ?? null,
    noRoom: !!status.noRoom,
    warn: [
      status.dialTooHigh ? 'Your engineering dial is above 50%, so new work won\'t count.' : null,
      lost.length ? `Won't count, agents did too much of it: ${lost.join(', ')}.` : null,
    ].filter(Boolean).join(' '),
    canChange: status.change.ok,
    changeNote: status.change.ok ? 'Then not again for a year.' : d ? `You can change this from ${d.year} Q${d.quarter} Wk ${d.week}.` : status.change.reason,
    // One already reached can't be gone for again.
    others: ambitionIds().filter((id) => id !== status.id && !s.ambition?.finished?.some((f) => f.id === id))
      .map((id) => ({ id, name: statusOf(s, id)?.name ?? id, cost: changeCost(s, status, id) })),
    // Offered once an ambition has been finished, and until then not at all.
    retire: retire?.id ? retire : null,
  };
}

// What the thing in the office stands for: the ambition's name and what the company becomes. null without one.
export function standsFor(s) {
  const a = s.ambition;
  if (!a) return null;
  return { id: a.id, stage: Math.min(STAGES, Math.max(1, a.stage ?? 1)), name: statusOf(s, a.id)?.name ?? null, line: AMBITION_LINES[a.id] ?? '' };
}

export function chipModel(status) {
  if (!status || status.next == null) return null;
  const step = status.steps[status.next];
  const counted = !(step.waits ?? status.waits) && step.have > 0;
  return {
    id: status.id, name: rowName(step), stage: status.stage + 1,
    count: counted ? stepProgress(status, step) : null,
    part: counted && step.target > 0 ? Math.min(1, step.have / step.target) : 0,
  };
}
