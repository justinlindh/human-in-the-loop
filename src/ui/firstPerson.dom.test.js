// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createFirstPerson } from './firstPerson.js';

let layer, fpApi, ctx, ui, frames, cardKey, locked;
beforeEach(() => {
  locked = null;
  Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => locked });
  document.exitPointerLock = () => { locked = null; document.dispatchEvent(new Event('pointerlockchange')); };
  cardKey = vi.fn();
  frames = [];
  vi.stubGlobal('requestAnimationFrame', (f) => { frames.push(f); return frames.length; });
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  layer = document.createElement('div');
  layer.className = 'hitl';
  document.body.append(layer);
  let m = 'off';
  fpApi = {
    seeAs: vi.fn(() => { m = 'seeAs'; return true; }),
    walk: vi.fn(() => { m = 'walk'; return true; }),
    exit: vi.fn(() => { m = 'off'; }),
    mode: () => m,
    input: vi.fn(),
  };
  ctx = { closeAll: vi.fn(), toast: vi.fn() };
  layer.requestPointerLock = vi.fn(() => { locked = layer; document.dispatchEvent(new Event('pointerlockchange')); });
  ui = createFirstPerson({ layer, controls: { renderer: { firstPerson: fpApi } }, ctx, sfx: vi.fn(), cardKey });
});
// An instance left in a mode would go on taking the next test's keys.
afterEach(() => { ui.exit(); vi.unstubAllGlobals(); document.body.replaceChildren(); });

const press = (code, key = code) => window.dispatchEvent(new KeyboardEvent('keydown', { code, key, bubbles: true, cancelable: true }));
const click = (el) => el.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'mouse', button: 0, bubbles: true }));
const hint = () => layer.querySelector('.fp-hint').textContent;

const step = () => { const f = frames.shift(); f?.(); };

it('walks: closes panels, hides the HUD, feeds held keys to the renderer and Esc leaves', () => {
  expect(ui.walk()).toBe(true);
  expect(ctx.closeAll).toHaveBeenCalled();
  expect(layer.classList.contains('fp-on')).toBe(true);
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', bubbles: true }));
  step();
  expect(fpApi.input).toHaveBeenLastCalledWith({ moveX: 0, moveZ: 1, yaw: 0, pitch: 0 });
  window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW', bubbles: true }));
  step();
  expect(fpApi.input).toHaveBeenLastCalledWith({ moveX: 0, moveZ: 0, yaw: 0, pitch: 0 });
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', bubbles: true }));
  expect(fpApi.exit).toHaveBeenCalled();
  expect(layer.classList.contains('fp-on')).toBe(false);
  expect(ui.active).toBe(false);
});

it('see as: no movement input, an Exit button leaves, and a refused view says why', () => {
  expect(ui.seeAs('s1', 'Ada')).toBe(true);
  expect(layer.querySelector('.fp-who').textContent).toBe('Seeing as Ada');
  step();
  expect(fpApi.input).not.toHaveBeenCalled();
  layer.querySelector('.fp-exit').click();
  expect(fpApi.exit).toHaveBeenCalled();
  fpApi.seeAs.mockReturnValueOnce(false);
  expect(ui.seeAs('gone')).toBe(false);
  expect(ctx.toast).toHaveBeenCalledWith(expect.stringMatching(/not around/), 'warn');
  expect(ui.active).toBe(false);
});

it('drops its controls when the renderer ends the mode by itself', () => {
  ui.walk();
  fpApi.exit();
  step();
  expect(ui.active).toBe(false);
});

for (const mode of ['walk', 'seeAs']) {
  it(`${mode}: hotkeys reach nothing behind the view, and Esc leaves`, () => {
    const hud = vi.fn();
    window.addEventListener('keydown', hud);
    if (mode === 'walk') ui.walk(); else ui.seeAs('s1', 'Ada');
    for (const [code, key] of [['KeyT', 't'], ['KeyU', 'u'], ['Space', ' '], ['Digit2', '2'], ['KeyQ', 'q'], ['KeyW', 'w']]) press(code, key);
    expect(hud).not.toHaveBeenCalled();
    expect(cardKey).not.toHaveBeenCalled();
    press('Escape', 'Escape');
    expect(ui.active).toBe(false);
    press('KeyT', 't');
    expect(hud).toHaveBeenCalledTimes(1);
    window.removeEventListener('keydown', hud);
  });

  it(`${mode}: a card takes the pointer and its keys, and the mode stays on after it`, () => {
    if (mode === 'walk') ui.walk(); else ui.seeAs('s1', 'Ada');
    press('KeyW', 'w');
    ui.update(true, true);
    expect(layer.classList.contains('fp-card')).toBe(true);
    expect(locked).toBeNull();
    press('Digit1', '1');
    expect(cardKey).toHaveBeenCalledTimes(1);
    press('KeyW', 'w');
    step();
    if (mode === 'walk') expect(fpApi.input).toHaveBeenLastCalledWith({ moveX: 0, moveZ: 0, yaw: 0, pitch: 0 });
    // A click that answers the card never takes the mouse.
    layer.requestPointerLock.mockClear();
    click(layer);
    expect(layer.requestPointerLock).not.toHaveBeenCalled();
    ui.update(true, false);
    expect(layer.classList.contains('fp-card')).toBe(false);
    expect(ui.mode).toBe(mode);
  });
}

it('walk: after the lock goes, a click anywhere on the view but a button takes it back', () => {
  ui.walk();
  expect(hint()).toMatch(/^WASD/);
  for (const sel of ['.fp-touch', '.fp-look']) {
    document.exitPointerLock();
    expect(hint()).toMatch(/^Click to look around/);
    layer.requestPointerLock.mockClear();
    click(layer.querySelector(sel));
    expect(layer.requestPointerLock).toHaveBeenCalledTimes(1);
    expect(hint()).toMatch(/^WASD/);
  }
  document.exitPointerLock();
  layer.requestPointerLock.mockClear();
  click(layer.querySelector('.fp-exit'));
  expect(layer.requestPointerLock).not.toHaveBeenCalled();
});

it('offers Walk only when the renderer has the views and nothing covers the scene', () => {
  ui.update(false);
  expect(layer.querySelector('.fp-walk').hidden).toBe(false);
  ui.update(true);
  expect(layer.querySelector('.fp-walk').hidden).toBe(true);
  const bare = createFirstPerson({ layer: document.createElement('div'), controls: { renderer: {} }, ctx, sfx: vi.fn() });
  expect(bare.available()).toBe(false);
  expect(bare.walk()).toBe(false);
});
