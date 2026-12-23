// How the company is funded: the money it starts with, and the card that asks (#2248).
import { B } from './balance.js';
import { generateStaff } from './staff.js';
import { raiseDecision } from './events.js';
import { EVENTS } from '../data/events.js';

// A company founded with funding 'ask' has none until the card is answered.
export const fundingOpen = (state) => state.founding?.funding === null;

// Funds a company that stands on the founders' savings, with what this funding has over 'bootstrapped'. An investor
// brings a little press and a couple of senior candidates who would not look at a garage otherwise.
export function takeFunding(state, id) {
  const own = B.funding.bootstrapped, perks = B.funding[id];
  state.founding.funding = id;
  state.cash += perks.cash - own.cash;
  state.brand += perks.brand - own.brand;
  for (let i = own.seniorCandidates; i < perks.seniorCandidates; i++) {
    state.candidates.push(generateStaff(state, { role: i % 2 ? 'designer' : 'engineer', seniority: 'senior' }));
  }
}

// Opens the card, asked by a founder who is in, one already on the first product if there is one. It opens as a
// card the player asked for does, so it neither waits in the queue nor spaces out the cards after it.
export function askFunding(ctx) {
  const { state } = ctx;
  const project = state.projects.find((j) => j.kind === 'new') ?? null;
  const founders = state.staff.filter((p) => p.founder);
  const here = founders.filter((p) => p.mood !== 'away');
  const who = here.find((p) => project && p.assignment.type === 'project' && p.assignment.targetId === project.id) ?? here[0] ?? founders[0] ?? null;
  return raiseDecision(ctx, 'founding_funding', who?.id ?? null, {
    asked: true, vars: { product: project?.name ?? null, founder: who?.name ?? 'Someone' },
    text: project ? null : EVENTS.founding_funding.noProductText,
  });
}
