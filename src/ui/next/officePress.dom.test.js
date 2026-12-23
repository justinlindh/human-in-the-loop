// @vitest-environment happy-dom
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createUI } from '../index.js';
import { createGame } from '../../sim/state.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); window.happyDOM.setURL('http://localhost/?ui=next'); });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); document.body.replaceChildren(); });

// The whole interface, so build mode's press handlers and the drawer's are both in place.
function office() {
  const s = createGame({ seed: 11 });
  const scene = document.createElement('canvas');
  scene.id = 'scene';
  const root = document.createElement('div');
  document.body.append(scene, root);
  let hit = null;
  createUI({ root, getState: () => s, dispatch: () => ({ ok: true }), controls: { renderer: { pick: () => hit } } });
  const press = (target, pointerType) => {
    // The fake clock starts at zero, where the guard against a touch's late click is still up.
    vi.advanceTimersByTime(1000);
    hit = target;
    for (const type of ['pointerdown', 'pointerup']) scene.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, clientX: 40, clientY: 40, pointerType }));
  };
  const panel = () => root.querySelector('.panel-wrap .panel');
  return { s, root, press, panel, person: s.staff[0] };
}

// One interface for both pointers: its handlers listen on the window for as long as the page lives.
it('a press on a person opens their page, and one on the floor closes it, by mouse and by touch', () => {
  const { press, panel, person } = office();
  for (const pointerType of ['mouse', 'touch']) {
    press({ kind: 'staff', id: person.id }, pointerType);
    expect(panel()?.querySelector('.nx-pp-card')).not.toBeNull();
    press({ kind: 'staff', id: person.id }, pointerType);
    expect(panel()?.querySelector('.nx-pp-card')).not.toBeNull();
    press(null, pointerType);
    expect(panel()).toBeNull();
  }
});
