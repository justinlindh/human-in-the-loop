// @vitest-environment happy-dom
import { expect, it, onTestFinished } from 'vitest';
import { B } from '../sim/balance.js';
import { betterLine, createTrainingCard, meansLines } from './trainingCard.js';
import { toastCondition } from './toasts.js';
import { STAT } from './stats.js';
import { createGame } from '../sim/state.js';
import { dispatch } from '../sim/index.js';

const KINDS = [...Object.keys(STAT), 'knowledge', 'meaning', 'mood', 'energy', 'stamina', 'loyalty', 'brand'];

it('says "better at" only of a skill', () => {
  for (const key of KINDS) {
    const [line] = meansLines({ stats: [{ key, from: 10, to: 20 }] }, 'Ines Kovac');
    expect(line).toBe(betterLine('Ines', key));
    expect(line.includes('better at'), `${key}: ${line}`).toBe(!!STAT[key]);
  }
  expect(betterLine('Ines', 'meaning')).toBe('Ines remembers why they do this.');
});

it('holds a carded person quiet for the week they landed in, and no longer', () => {
  const layer = document.createElement('div');
  const card = createTrainingCard(layer, { getState: () => ({ staff: [] }) });
  window.dispatchEvent(new CustomEvent('hitl:trainingCard', { detail: { phase: 'due', ids: ['s1'] } }));
  expect(card.carded(5).has('s1')).toBe(true);
  expect(card.carded(5).has('s1')).toBe(true);
  expect(card.carded(6).has('s1')).toBe(false);
});

it('drops "off to a course" once they are back', () => {
  // A course is offered only while big trainings are switched off.
  const was = B.bigTraining.enabled;
  onTestFinished(() => { B.bigTraining.enabled = was; });
  B.bigTraining.enabled = false;
  const s = createGame({ seed: 11 });
  s.cash = 1e6;
  const p = s.staff[0];
  const sent = dispatch(s, { type: 'train', staffId: p.id, program: 'course' });
  const toast = sent.events.find((e) => e.type === 'toast');
  const holds = toastCondition(toast.text, () => s, toast.subjectId);
  expect(holds()).toBe(true);
  p.training = null;
  expect(holds()).toBe(false);
});
