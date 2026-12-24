// Mounts the screen around the panels for a test, on a desktop-sized window.
import { createNextUI } from './index.js';
import { createLeftNeeds } from '../leftNeeds.js';

export function mountScreen(s, over = {}) {
  window.happyDOM.setViewport({ width: 1600, height: 900 });
  const layer = document.body.appendChild(document.createElement('div'));
  const ok = () => ({ ok: true });
  const ui = { act: ok, open() {}, openMoney() {}, setSpeed() {}, extraNeeds: () => [], leftNeeds: createLeftNeeds({ act: ok, live: () => s }), ...over };
  const chatPanel = { el: document.createElement('div'), maximized: false, toggle() {}, setMax() {}, revealPrompt() {} };
  const screen = createNextUI({ layer, getState: () => s, controls: { getSpeed: () => 1, getQuality: () => 'high' }, ui, chatPanel, choose() {} });
  screen.update(s);
  return {
    layer,
    update: () => screen.update(s),
    runway: () => layer.querySelector('.nx-runway').textContent,
    rows: () => [...layer.querySelectorAll('.nx-needs .nx-row')],
  };
}
