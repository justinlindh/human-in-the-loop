import { describe, it, expect, afterEach, vi } from 'vitest';

const images = [];
async function setup({ lessMotion = false } = {}) {
  images.length = 0;
  vi.resetModules();
  vi.stubGlobal('Image', class {
    constructor() { images.push(this); }
    decode() { return new Promise((resolve, reject) => { this.arrive = resolve; this.fail = reject; }); }
  });
  vi.stubGlobal('matchMedia', () => ({ matches: lessMotion }));
  return import('./emotes.js');
}
afterEach(() => vi.unstubAllGlobals());

describe('the marks over heads', () => {
  it('starts loading every picture with the module and shares one texture per mark', async () => {
    const { EMOTES, emoteTexture, emoteMaterial } = await setup();
    expect(images.map((i) => i.src)).toEqual(EMOTES.map((k) => `/icons/topics/mark.${k}.webp`));
    expect(emoteMaterial('zzz')).toBe(emoteMaterial('zzz'));
    expect(emoteMaterial('zzz').map).toBe(emoteTexture('zzz'));
    expect(images).toHaveLength(EMOTES.length);
  });
  it('uploads a picture once it has arrived', async () => {
    const { EMOTES, emoteTexture } = await setup();
    const t = emoteTexture('heart');
    expect(t.version).toBe(0);
    images[EMOTES.indexOf('heart')].arrive();
    await new Promise((r) => setTimeout(r));
    expect(t.version).toBe(1);
  });
  it('is loaded once every picture has arrived or failed', async () => {
    const { loadEmotes } = await setup();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let loaded = false;
    const all = loadEmotes().then(() => { loaded = true; });
    images.slice(1).forEach((i) => i.arrive());
    await new Promise((r) => setTimeout(r));
    expect(loaded).toBe(false);
    images[0].fail();
    await all;
    expect(loaded).toBe(true);
    expect(warn).toHaveBeenCalledWith('emotes: could not load sweat');
    warn.mockRestore();
  });
  it('shows the exclamation mark for a kind it does not know', async () => {
    const { emoteTexture } = await setup();
    expect(emoteTexture('shrug')).toBe(emoteTexture('exclamation'));
  });
  it('keeps every mark away while it is quiet, whatever the camera asks, and brings them back', async () => {
    const { emoteMaterial, showMarks, quietMarks } = await setup();
    const early = emoteMaterial('heart');
    quietMarks(true);
    showMarks(0.5);
    showMarks(1);
    expect([early.visible, emoteMaterial('storm').visible]).toEqual([false, false]);   // one made meanwhile too
    showMarks(0.5);
    quietMarks(false);
    expect([early.visible, early.opacity, emoteMaterial('storm').opacity]).toEqual([true, 0.5, 0.5]);
    showMarks(1);
    expect(early.opacity).toBe(1);
  });
  it('pops a little past full size, then settles and floats', async () => {
    const { emotePop, emoteBob } = await setup();
    const ages = Array.from({ length: 40 }, (_, i) => emotePop(i / 100));
    expect(ages[0]).toBeLessThan(0.01);
    expect(Math.max(...ages)).toBeGreaterThan(1.05);
    expect(Math.max(...ages)).toBeLessThan(1.15);
    expect(ages.at(-1)).toBe(1);
    expect(emoteBob(0.5)).not.toBe(0);
  });
  it('is simply there under reduced motion', async () => {
    const { emotePop, emoteBob } = await setup({ lessMotion: true });
    expect([emotePop(0), emotePop(0.1), emoteBob(0.5)]).toEqual([1, 1, 0]);
  });
});
