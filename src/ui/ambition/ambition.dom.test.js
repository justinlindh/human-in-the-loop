// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAmbitionChoices } from './card.js';
import { createAmbitionReport } from './report.js';
import { createAmbitionEnding } from './ending.js';
import { createAmbitionChip } from './chip.js';

afterEach(() => document.body.replaceChildren());

const ambitions = ['craft', 'people', 'growth', 'trust'].map((id) => ({
  id, name: `${id} name`, purpose: `Purpose of ${id}`, today: `Today: ${id}`,
  steps: [{ name: 'one', rule: 'first rule' }, { name: 'two', rule: 'second rule' }, { name: 'three', rule: 'third rule', locked: id === 'people' ? 'From the Agents era on' : null }],
}));
const steps = (met) => ['a', 'b', 'c'].map((id, i) => ({ id, name: id, now: id, met: met[i] }));
const q = (sel) => [...document.querySelectorAll(sel)];

describe('the ambition card', () => {
  const card = () => {
    const c = createAmbitionChoices(ambitions, { pay: 'about $2.6M', bonus: 'score +10%' });
    document.body.append(c.el);
    return c;
  };

  it('shows the pay and the bonus, and picks nothing until asked', () => {
    const c = card();
    expect(document.body.textContent).toContain('Each step pays about $2.6M');
    expect(document.body.textContent).toContain('All three: a win, score +10%');
    expect(q('.amb-on')).toHaveLength(0);
    expect(c.buttons).toHaveLength(4);
  });

  it('shows the chosen one in full for a phone', () => {
    card().select(2);
    expect(q('.amb-on')).toHaveLength(1);
    expect(document.querySelector('.amb-detail').textContent).toContain('Today: growth');
    expect(document.querySelector('.amb-big').getAttribute('src')).toBe('./icons/topics/ambition.growth.3.webp');
  });

  it('opens a step\'s rule with a press and closes it with the next', () => {
    card();
    const step = q('.amb-step')[1];
    step.click();
    expect(document.querySelector('.amb-rule').hidden).toBe(false);
    expect(document.querySelector('.amb-rule').textContent).toContain('Purpose of craft');
    expect(document.querySelector('.amb-rule').textContent).toContain('two: second rule');
    step.click();
    expect(document.querySelector('.amb-rule').hidden).toBe(true);
  });
});

describe('the ambition in Reports', () => {
  it('colours one stage for each step reached, whichever step it was', () => {
    const r = createAmbitionReport({ onChange: () => {} });
    document.body.append(r.el);
    r.set({ id: 'people', name: 'A place', steps: steps([false, true, false]), canChange: true, others: [] });
    expect(q('figure:not(.amb-ahead)')).toHaveLength(1);
    expect(q('figure.amb-ahead')).toHaveLength(2);
    expect(document.querySelector('.hud-needs-title').textContent).toBe('A place: 1 of 3');
  });

  it('changes your mind only after naming the new one and pressing again', () => {
    const onChange = vi.fn();
    const r = createAmbitionReport({ onChange });
    document.body.append(r.el);
    r.set({ id: 'people', name: 'A place', steps: steps([false, false, false]), canChange: true, changeNote: 'Once a year.', others: [{ id: 'trust', name: 'Trusted' }] });
    const by = (text) => q('button').find((b) => b.textContent === text);
    by('Change your mind').click();
    expect(by('Yes, start again from zero').hidden).toBe(true);
    by('Trusted').click();
    expect(onChange).not.toHaveBeenCalled();
    by('Yes, start again from zero').click();
    expect(onChange).toHaveBeenCalledWith('trust');
  });
});

describe('the ending and the next step', () => {
  it('offers to retire only when allowed, and says when the company can still fail', () => {
    document.body.append(createAmbitionEnding({ name: 'A place', line: 'Still here.', canRetire: false, canFail: true, retireLater: 'From year 10.' }, {}));
    expect(q('button')).toHaveLength(1);
    expect(document.body.textContent).toContain('The company can still fail.');
    expect(document.body.textContent).toContain('From year 10.');
  });

  it('retires only on a second press, and says so before it', () => {
    const onRetire = vi.fn();
    document.body.append(createAmbitionEnding({ name: 'A place', line: 'Still here.', bonus: 10, canRetire: true }, { onRetire }));
    const retire = document.querySelector('.amb-retire');
    expect(retire.textContent).toContain('Final score +10%');
    retire.click();
    expect(onRetire).not.toHaveBeenCalled();
    expect(retire.textContent).toContain('the run ends and the score is final');
    retire.click();
    expect(onRetire).toHaveBeenCalledTimes(1);
  });

  it('draws a bar only once something counts', () => {
    const chip = createAmbitionChip({ onOpen: () => {} });
    document.body.append(chip.el);
    chip.set({ id: 'people', name: 'seniors', count: null, part: 0, stage: 1 });
    expect(document.querySelector('.amb-chip-bar').hidden).toBe(true);
    chip.set({ id: 'people', name: 'seniors', count: '7 of 10', part: 0.7, stage: 1 });
    expect(document.querySelector('.amb-chip-count').textContent).toBe('7 of 10');
    chip.set(null);
    expect(chip.el.hidden).toBe(true);
  });
});
