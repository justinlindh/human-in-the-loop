// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { createOffice } from './office.js';

afterEach(() => { document.body.replaceChildren(); delete document.elementFromPoint; });

// Chairs by desk id, as screen points.
function office(chairs, { spotlight = null } = {}) {
  const layer = document.createElement('div');
  layer.className = 'hitl';
  const root = document.createElement('div');
  layer.append(root);
  document.body.append(layer);
  const renderer = {
    spotlight: () => spotlight,
    screenRectOf: ({ kind, id }) => (kind === 'seat' && chairs[id] ? { left: chairs[id][0], top: chairs[id][1], width: 0, height: 0 } : null),
  };
  const o = createOffice({ root, getRenderer: () => renderer });
  const onClick = vi.fn();
  const show = (plus, now = 1000) => { o.set([{ seats: Object.keys(chairs), plus, text: 'Hire for this desk', onClick }]); o.place(now); return root.querySelector('.nx-deskmark'); };
  return { root, show, onClick };
}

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

it('takes another free desk when a chair is off screen or behind a panel', () => {
  const t = office({ off: [-50, 200], covered: [500, 200], free: [100, 200] });
  const panel = document.createElement('div');
  t.root.parentElement.append(panel);
  document.elementFromPoint = (x) => (x > 400 ? panel : null);
  expect(t.show(false).style.transform).toBe('translate(100px, 200px)');
});

it('shows nothing when no chair is in view, or during a filmed moment', () => {
  expect(office({ off: [-50, 200] }).show(true).hidden).toBe(true);
  document.body.replaceChildren();
  expect(office({ d1: [100, 200] }, { spotlight: { kind: 'launch' } }).show(true).hidden).toBe(true);
});
