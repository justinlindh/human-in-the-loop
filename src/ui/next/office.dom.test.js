// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { createOffice } from './office.js';

afterEach(() => { document.body.replaceChildren(); delete document.elementFromPoint; });

// Chairs by desk id, as screen points.
function office(chairs, { spotlight = null, view } = {}) {
  const layer = document.createElement('div');
  layer.className = 'hitl';
  const root = document.createElement('div');
  layer.append(root);
  document.body.append(layer);
  const renderer = {
    spotlight: () => spotlight,
    view,
    screenRectOf: ({ kind, id }) => (kind === 'seat' && chairs[id] ? { left: chairs[id][0], top: chairs[id][1], width: 0, height: 0 } : null),
  };
  const o = createOffice({ root, getRenderer: () => renderer });
  const onClick = vi.fn();
  const show = (plus, now = 1000) => { o.set([{ seat: Object.keys(chairs)[0], plus, text: 'Hire for this desk', onClick }]); o.place(now); return root.querySelector('.nx-deskmark'); };
  return { root, show, onClick, place: (now) => o.place(now) };
}

it('looks for something over a mark that has not moved only twice a second', () => {
  const t = office({ d1: [100, 200] });
  const hit = vi.fn(() => null);
  document.elementFromPoint = hit;
  t.show(true, 1000);
  const once = hit.mock.calls.length;
  for (let now = 1100; now < 1500; now += 100) t.place(now);
  expect(hit.mock.calls.length).toBe(once);
  t.place(1500);
  expect(hit.mock.calls.length).toBe(2 * once);
});

it('follows a moving camera every frame, without looking for cover any more often', () => {
  const chairs = { d1: [100, 200] };
  const view = { x: 0 };
  const t = office(chairs, { view: () => view });
  const hit = vi.fn(() => null);
  document.elementFromPoint = hit;
  const el = t.show(true, 1000);
  const once = hit.mock.calls.length;
  for (let i = 1; i <= 5; i++) {
    view.x = i; chairs.d1 = [100 + i * 10, 200];
    t.place(1000 + i * 16);
    expect(el.style.transform).toBe(`translate(${100 + i * 10}px, 200px)`);
  }
  expect(hit.mock.calls.length).toBe(once);
  chairs.d1 = [900, 200];
  t.place(1096);
  expect(el.style.transform).toBe('translate(150px, 200px)');
});

it('marks the chair with a named "+" that opens hiring', () => {
  const t = office({ d1: [100, 200] });
  const el = t.show(true);
  expect(el.hidden).toBe(false);
  expect(el.classList.contains('nx-plus')).toBe(true);
  expect(el.style.transform).toBe('translate(100px, 200px)');
  const button = el.querySelector('button');
  expect(button.getAttribute('aria-label')).toBe('Hire for this desk');
  button.click();
  expect(t.onClick).toHaveBeenCalled();
});

it('shows nothing for a chair behind a panel, rather than moving to another desk', () => {
  const t = office({ covered: [500, 200], free: [100, 200] });
  const panel = document.createElement('div');
  t.root.parentElement.append(panel);
  document.elementFromPoint = (x) => (x > 400 ? panel : null);
  expect(t.show(false).hidden).toBe(true);
});

it('shows nothing when no chair is in view, or during a filmed moment', () => {
  expect(office({ off: [-50, 200] }).show(true).hidden).toBe(true);
  document.body.replaceChildren();
  expect(office({ d1: [100, 200] }, { spotlight: { kind: 'launch' } }).show(true).hidden).toBe(true);
});

it('leaves out a mark that would lie over the incident card, until the card goes', () => {
  const t = office({ d1: [100, 200] });
  document.elementFromPoint = () => null;
  const rect = (left, top) => () => ({ left, top, right: left + 100, bottom: top + 40, width: 100 });
  const el = t.show(false, 1000);
  el.firstElementChild.getBoundingClientRect = rect(100, 200);
  const card = document.createElement('div');
  card.className = 'inccard';
  card.getBoundingClientRect = rect(150, 210);
  t.root.parentElement.append(card);
  t.place(1100);
  expect(el.style.visibility).toBe('hidden');
  card.remove();
  t.place(1200);
  expect(el.style.visibility).toBe('');
});

it("drops a person's words below the bar when they would lie under it", () => {
  const root = document.createElement('div');
  const bar = document.createElement('div');
  bar.className = 'nx-top';
  bar.getBoundingClientRect = () => ({ left: 0, top: 0, right: 320, bottom: 150, width: 320 });
  root.append(bar);
  document.body.append(root);
  const o = createOffice({ root, getRenderer: () => ({ screenRectOf: () => ({ left: 100, top: 160, width: 20, height: 40 }) }) });
  o.set([{ id: 's1', text: 'What are we making?', onClick: () => {} }]);
  const el = root.querySelector('.nx-mark');
  el.firstElementChild.getBoundingClientRect = () => ({ left: 40, top: 110, right: 190, bottom: 154, width: 150, height: 44 });
  o.place(1000);
  expect(el.style.transform).toBe('translate(110px, 204px)');
});
