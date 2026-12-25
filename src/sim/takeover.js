import { B } from './balance.js';
import { runBot } from './bots.js';
import { handOverFeats } from './packs.js';
import { ambitionPiece } from './office.js';
import { FUNDING } from '../data/funding.js';

export const canTakeOver = (era) => Object.hasOwn(B.takeover.scoreMult, era);

// Preserve the predecessor's clock and earned records; entry metadata controls the score.
export function buildTakeover({ startEra, funding, ...options }) {
  if (!canTakeOver(startEra)) throw new Error('Takeover is available from ChatGBT onward in the era preview.');
  if (!Object.hasOwn(FUNDING, funding)) throw new Error('Unknown takeover funding.');
  const bot = B.takeover.bot;
  const state = runBot(bot, options.seed, B.runWeeks, {
    founding: { ...options, funding }, stopWhen: (s) => s.era.id === startEra,
  }).state;
  if (state.gameOver || state.era.id !== startEra) {
    throw new Error(`This company did not reach ${startEra === 'chatgbt' ? 'ChatGBT' : 'Agents'} under its previous management. Try another seed, founder pair or funding source, or found a company.`);
  }
  delete state.flags.botDecorFull;
  delete state.flags.botStandup;
  handOverFeats(state);
  // The predecessor's launches are no news to the player, whose own first one in a category still gets the card.
  state.flags.launchedIn = {};
  for (const p of state.products) p.launchNote = false;
  // Nor do the people who left before the player came: the goodbye for an old hand is still to come, and nobody
  // writes about, or keeps a thing of, someone the player never met.
  delete state.flags.longestServedLeft;
  delete state.flags.missed;
  delete state.flags.missedLines;
  state.leftBehind = [];
  // What the company is for is the player's to answer.
  state.purpose = null;
  state.ambition = null;
  delete state.flags.missionAsked;
  state.office.placed = state.office.placed.filter((p) => p !== ambitionPiece(state));
  Object.assign(state.founding, {
    startMode: 'takeover', takeoverEra: startEra, takeoverWeek: state.week, takeoverBot: bot,
    eraScoreMult: B.takeover.scoreMult[startEra],
  });
  return state;
}
