// An upright phone's calmer screen: pause, speed and the menu key stand in the money bar, the advisors and
// mail move behind the menu key, and one camera key holds Walk and the turn buttons. Its look is calm.css.
import { h, setHidden } from '../dom.js';

export const calmLayout = (size) => size === 'phone' && innerWidth <= 480;

export function createCalm({ layer, root, top, time, keys, menuKey, bulb, mail, mailCount, openSettings, openNumbers }) {
  let on = false;
  const settings = h('button.hud-btn', { type: 'button', text: 'Settings', onclick: () => { close(); openSettings(); } });
  const pop = h('div.hud-frame.hud-morepop', { 'data-occludes': '', hidden: true }, settings);
  const camKey = h('button.hud-btn.hud-cam', { type: 'button', 'data-occludes': '', 'aria-label': 'Camera', 'aria-expanded': 'false', hidden: true, text: '⟳', onclick: () => {
    const open = layer.classList.toggle('hud-camopen');
    camKey.setAttribute('aria-expanded', String(open));
  } });
  root.append(pop, camKey);

  const close = () => { setHidden(pop, true); menuKey.setAttribute('aria-expanded', 'false'); };
  const extras = () => [bulb, mail].filter((b) => b && !b.hidden && b.style.display !== 'none');
  menuKey.addEventListener('click', () => {
    // With nothing else behind it, the key goes straight to the settings.
    if (!on || !extras().length) return openSettings();
    const opening = pop.hidden;
    setHidden(pop, !opening);
    menuKey.setAttribute('aria-expanded', String(opening));
  });
  pop.addEventListener('click', (e) => { if (e.target.closest('button')) close(); });
  addEventListener('pointerdown', (e) => { if (!pop.hidden && !pop.contains(e.target) && !menuKey.contains(e.target)) close(); }, true);
  addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); }, true);
  // Anywhere on the bar that is not a key or a figure of its own opens the numbers.
  top.addEventListener('click', (e) => { if (on && !e.target.closest('button, .hud-explains')) openNumbers(); });

  function set(next) {
    if (next === on) return;
    on = next;
    layer.classList.toggle('hud-calm', on);
    layer.classList.remove('hud-camopen');
    close();
    setHidden(camKey, !on);
    if (on) {
      top.append(keys);
      pop.prepend(...[bulb, mail].filter(Boolean));
    } else {
      time.prepend(keys);
      menuKey.before(...[bulb, mail].filter(Boolean));
    }
  }

  // The menu key carries a dot while something behind it is new.
  function update() {
    const news = on && (!!bulb?.querySelector('.advcount.show') || !!bulb?.classList.contains('glow') || (!mail.hidden && !mailCount.hidden));
    if (menuKey.classList.contains('hud-dot') === news) return;
    menuKey.classList.toggle('hud-dot', news);
    menuKey.setAttribute('aria-label', news ? 'Menu: something new' : 'Menu');
  }

  return { set, update, get on() { return on; } };
}
