// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest';
import { createWhatsNew, readCard } from './whatsNew.js';

const item = (n) => ({ title: `Change ${n}`, line: `What change ${n} does.`, image: `${n}.webp` });
const data = { version: 'v1.2.0', id: '2030-01-01', items: [item(1), item(2)] };
const served = (body, ok = true) => async () => ({ ok, json: async () => body });
const build = (fetcher = served(data), version = 'v1.2.0') => createWhatsNew({ layer: document.body, version, base: '/', fetcher });

beforeEach(() => { localStorage.clear(); document.body.replaceChildren(); });

describe('the card file', () => {
  it('is used only for its own version, with a title, line and picture on every item shown', () => {
    expect(readCard(data, 'v1.2.0').items).toHaveLength(2);
    expect(readCard(data, 'v1.3.0')).toBeNull();
    expect(readCard({ ...data, id: undefined }, 'v1.2.0')).toBeNull();
    expect(readCard({ ...data, items: [] }, 'v1.2.0')).toBeNull();
    expect(readCard({ ...data, items: [{ title: 'No picture', line: 'x' }] }, 'v1.2.0')).toBeNull();
    expect(readCard({ ...data, items: [item(1), item(2), item(3), item(4)] }, 'v1.2.0').items).toHaveLength(3);
  });
});

describe('the card', () => {
  it('stays closed for a later version with the same id, and opens for a new id', async () => {
    await build().offer();
    document.querySelector('.wn-done').click();
    await build(served({ ...data, version: 'v1.3.0' }), 'v1.3.0').offer();
    expect(document.querySelector('.wn')).toBeNull();
    await build(served({ ...data, version: 'v1.3.0', id: '2030-01-02' }), 'v1.3.0').offer();
    expect(document.querySelector('.wn')).not.toBeNull();
    document.querySelector('.wn-done').click();
  });

  it('tells a returning player the game\'s own note once, with or without a card', async () => {
    const note = { id: 'n1', text: 'The screens are new.' };
    const bare = () => createWhatsNew({ layer: document.body, version: 'v1.2.0', note, base: '/', fetcher: served({ items: [] }) });
    await bare().offer();
    expect(document.querySelector('.wn-note').textContent).toBe(note.text);
    expect(document.querySelectorAll('.wn-item')).toHaveLength(0);
    document.querySelector('.wn-done').click();
    await bare().offer();
    expect(document.querySelector('.wn')).toBeNull();
  });

  it('does not tell a note to someone on their first visit', async () => {
    const make = () => createWhatsNew({ layer: document.body, version: 'v1.2.0', note: { id: 'n1', text: 'New.' }, base: '/', fetcher: served(data) });
    await make().firstVisit();
    await make().offer();
    expect(document.querySelector('.wn')).toBeNull();
  });

  it('opens once for an id, and again when asked', async () => {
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
    await card.firstVisit();
    await card.offer();
    expect(document.querySelector('.wn')).toBeNull();
    localStorage.clear();
    await build().offer(() => false);
    expect(document.querySelector('.wn')).toBeNull();
  });

  it('names the day in place of the version while the card is older than the release', async () => {
    const chip = async (body) => {
      document.body.replaceChildren();
      const card = build(served(body));
      await card.loaded;
      card.open();
      const text = document.querySelector('.wn-ver').textContent;
      card.close();
      return text;
    };
    expect(await chip({ ...data, older: true })).toBe('New on January 1');
    expect(await chip(data)).toBe('v1.2.0');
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
