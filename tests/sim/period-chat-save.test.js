import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadGame, saveGame, SAVE_KEY } from '../../src/save/save.js';
import { dispatch, tick } from '../../src/sim/index.js';

const fixtures = JSON.parse(readFileSync(new URL('../fixtures/period-chat-saves.json', import.meta.url)));
const memory = (state) => {
  const map = new Map([[SAVE_KEY, JSON.stringify(state)]]);
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) };
};

it.each(Object.keys(fixtures))('round trips an existing %s save with open replies and queued post responses', (era) => {
  const original = structuredClone(fixtures[era]);
  const storage = memory(original);
  const loaded = loadGame(storage);
  expect(loaded.ok).toBe(true);
  const s = loaded.state;
  // A save from before the inbox and the boombox loads with an empty inbox and the radio off; otherwise it
  // plays on exactly as saved.
  expect(s.mail).toEqual([]);
  original.mail ??= [];
  expect(s.asks).toEqual([]);
  original.asks ??= [];
  // An old save doesn't know which questions its player has seen, so each marked one is asked once more.
  expect(s.firstAsksSeen).toEqual([]);
  original.firstAsksSeen ??= [];
  expect(s.asksSeen).toEqual([]);
  original.asksSeen ??= [];
  expect(s.officeLog).toEqual([]);
  original.officeLog ??= [];
  expect(s.needsLeft).toEqual({});
  original.needsLeft ??= {};
  expect(s.leftBehind).toEqual([]);
  original.leftBehind ??= [];
  // A save from before menus arrived one by one has them all, and shows no tips.
  expect(s.tipsSeen).toBeNull();
  original.tipsSeen = null;
  expect(s.unlocks).toMatchObject({ office: 0, company: 0 });
  Object.assign(original.unlocks, { office: 0, company: 0 });
  expect(s.radio).toEqual({ on: false, station: null });
  original.radio ??= { on: false, station: null };
  expect(s.droughtPending).toBe(false);
  original.droughtPending ??= false;
  // A save from before theme packs loads with the two base packs.
  expect(s.founding.packs).toEqual(['cubicle_classics', 'incubator_season']);
  original.founding.packs ??= ['cubicle_classics', 'incubator_season'];
  expect(s.chatLog).toEqual(original.chatLog);
  // An old save's prompts load unshown (shownWeek null) and with no size, as the contract asks.
  for (const p of original.chatPrompts) { p.shownWeek ??= null; p.size ??= null; }
  expect(s.chatPrompts).toEqual(original.chatPrompts);
  // Nobody in an old save has a recorded training, so everyone can go now.
  // Their stamina is dropped, since Energy comes from strain alone, and so are speed and knowledge, which the
  // level stands for. Nobody mentors anyone.
  for (const p of [...original.staff, ...original.candidates]) {
    p.trainedWeek ??= null;
    p.training ??= null;
    p.menteeId ??= null;
    Object.assign(p, { learned: { toward: 0, year: {} }, bigTrainedWeek: null, conferenceWeek: null });
    delete p.stamina;
    delete p.speed;
    delete p.knowledge;
  }
  // It is from before a company's size cost it anything, so it grows into that from the week it is loaded.
  original.flags.sizeEaseWeek = original.week;
  original.training ??= { sinceBreakthrough: 0, lastBreakthroughWeek: null, lastIdeaWeek: null, landed: {} };
  original.comboIdeas ??= {};
  // It has no trainings on offer yet, and nobody learns at work until the player says so.
  expect(s.learning).toEqual({ level: 'none', changedWeek: null });
  original.learning = { level: 'none', changedWeek: null };
  expect(s.bigTraining).toEqual({ offers: [], until: null, used: false, current: null });
  original.bigTraining = { offers: [], until: null, used: false, current: null };
  // Nothing in an old save says when its products last shipped, and these companies have none.
  expect(s.flags.releasedWeek).toEqual({});
  original.flags.releasedWeek ??= {};
  expect(s.flags.launchedIn).toEqual({});
  original.flags.launchedIn ??= {};
  expect(s.flags.posts).toEqual(original.flags.posts);
  expect(s.founding).toEqual(original.founding);
  expect(s.era).toEqual(original.era);
  const promptId = s.chatPrompts[0].id;
  const action = { type: 'answerPrompt', promptId, choice: 1 };
  expect(dispatch(s, action)).toEqual(dispatch(original, action));
  expect(s.chatPrompts[0].resolved.choice).toBe(1);
  expect(s.chatLog.some((m) => m.replyTo === s.chatPrompts[0].chatId)).toBe(true);
  for (let i = 0; i < 3; i++) {
    if (s.pendingDecision) {
      const choice = s.pendingDecision.choices.findIndex((c) => c.available);
      const answer = { type: 'resolveDecision', choice };
      expect(dispatch(s, answer)).toEqual(dispatch(original, answer));
    }
    expect(tick(s)).toEqual(tick(original));
  }
  expect(s.chatLog.some((m) => m.text === 'Back after lunch.')).toBe(true);
  expect(s).toEqual(original);
  expect(saveGame(s, storage)).toBe(true);
  const again = loadGame(storage);
  expect(again.ok).toBe(true);
  expect(again.state).toEqual(s);
  expect(tick(again.state)).toEqual(tick(s));
  expect(again.state).toEqual(s);
});
