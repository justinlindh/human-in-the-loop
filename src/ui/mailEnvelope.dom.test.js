// @vitest-environment happy-dom
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import { createMailButton } from './mail.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
afterEach(() => { document.body.replaceChildren(); });

const mail = (o = {}) => ({ id: 'm', kind: 'k', week: 10, from: { name: 'A' }, category: 'vendor', subject: 'Hi', body: 'x', read: null, options: [], expiresWeek: null, resolved: null, archived: false, ...o });
const letter = mail({ id: 'L', category: 'investor', subject: 'Offer', options: [{ label: 'Yes' }] });
const flavour = mail({ id: 'F' });

it('the envelope pulses and counts for an unread letter only, until it is read', () => {
  const btn = createMailButton({ open: () => {} });
  document.body.append(btn.el);
  btn.update({ week: 12, mail: [letter, flavour] });
  expect(btn.el.classList.contains('pulse')).toBe(true);
  expect(btn.el.querySelector('.mailcount').textContent).toBe('1');
  btn.update({ week: 12, mail: [{ ...letter, read: 12 }, flavour] });
  expect(btn.el.classList.contains('pulse')).toBe(false);
  expect(btn.el.querySelector('.mailcount').textContent).toBe('');
});
