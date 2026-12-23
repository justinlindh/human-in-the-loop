import { B } from './balance.js';
import { registerAction } from './registry.js';

// The one-time tips this company's player has seen, by the week each was shown. The sim only keeps them so they
// survive a save: ui owns the keys and the texts. null (a company from before the tips) means it shows none.
registerAction('seeTip', ({ state }, { key }) => {
  if (typeof key !== 'string' || !key || key.length > B.tipKeyLength) return { ok: false, reason: 'Bad key' };
  if (state.tipsSeen && !Object.hasOwn(state.tipsSeen, key)) state.tipsSeen[key] = state.week;
  return { ok: true, noteOnly: true };
});
