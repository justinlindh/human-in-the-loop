// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest';
import { createWhatsNew, readCard } from './whatsNew.js';

const item = (n) => ({ title: `Change ${n}`, line: `What change ${n} does.`, image: `${n}.webp` });
const data = { version: 'v1.2.0', items: [item(1), item(2)] };
const served = (body, ok = true) => async () => ({ ok, json: async () => body });
const build = (fetcher = served(data), version = 'v1.2.0') => createWhatsNew({ layer: document.body, version, base: '/', fetcher });

beforeEach(() => { localStorage.clear(); document.body.replaceChildren(); });

describe('the card file', () => {
  it('is used only for its own version, with a title, line and picture on every item shown', () => {
    expect(readCard(data, 'v1.2.0').items).toHaveLength(2);
    expect(readCard(data, 'v1.3.0')).toBeNull();
    expect(readCard({ version: 'v1.2.0', items: [] }, 'v1.2.0')).toBeNull();
    expect(readCard({ version: 'v1.2.0', items: [{ title: 'No picture', line: 'x' }] }, 'v1.2.0')).toBeNull();
    expect(readCard({ version: 'v1.2.0', items: [item(1), item(2), item(3), item(4)] }, 'v1.2.0').items).toHaveLength(3);
  });
});

describe('the card', () => {
  it('opens once for a version, and again when asked', async () => {
    const first = build();
    await first.offer();
    expect([...document.querySelectorAll('.wn-item b')].map((b) => b.textContent)).toEqual(['Change 1', 'Change 2']);
    expect(document.querySelector('.wn-pic').getAttribute('src')).toBe('/whats-new/1.webp');
    document.querySelector('.wn-done').click();
    expect(document.querySelector('.wn')).toBeNull();

    const next = build();
    await next.offer();
    expect(document.querySelector('.wn')).toBeNull();
    next.open();
    expect(document.querySelector('.wn')).not.toBeNull();
    dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(document.querySelector('.wn')).toBeNull();
  });

  it('never greets a first visit, and waits for no one who has moved on', async () => {
    const card = build();
    card.firstVisit();
    await card.offer();
    expect(document.querySelector('.wn')).toBeNull();
    localStorage.clear();
    await build().offer(() => false);
    expect(document.querySelector('.wn')).toBeNull();
  });

  it('is absent without a file, offline or for a release with nothing to show', async () => {
    for (const fetcher of [served(null, false), async () => { throw new Error('offline'); }, served({ version: 'v1.2.0', items: [] })]) {
      const card = build(fetcher);
      await card.offer();
      card.open();
      expect(card.has()).toBe(false);
      expect(document.querySelector('.wn')).toBeNull();
    }
  });
});
