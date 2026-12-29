// How tall the needs list may be, given the room above whatever rises from the bottom. Upright, the turn
// buttons take a row under the list, unless that would cut into its first answers, or into the header of a
// folded list.
export const TURN_ROW = 56;

export function listCap(needs, room, upright) {
  let cap = room;
  if (upright) {
    const first = needs.querySelector(needs.classList.contains('hud-folded') ? '.hud-needhead' : '.hud-acts');
    const whole = first ? first.getBoundingClientRect().bottom - needs.getBoundingClientRect().top + needs.scrollTop : 0;
    if (whole <= room - TURN_ROW) cap = room - TURN_ROW;
  }
  return `${Math.max(0, cap)}px`;
}

// On a desktop the chat box gives way to the needs list: its oldest lines go, then the head over its box,
// until the list shows whole. `keep` is how many of the newest lines stay whatever the list wants. Returns
// the height the list may take above what is left.
export const SHED = 'hud-shed';
export const BARE = 'hud-bare';
const GAP = 8;

export function giveWay(needs, yak, { lines, keep, others = [] }) {
  const all = [...lines.children];
  for (const el of [lines, ...all]) el.classList.remove(SHED);
  yak.classList.remove(BARE);
  const whole = needs.scrollHeight + needs.offsetHeight - needs.clientHeight;
  const head = yak.querySelector(':scope > .hud-mascot');
  const rise = () => (head && !yak.classList.contains(BARE) ? Math.max(0, -head.offsetTop) : 0);
  const room = () => Math.min(yak.offsetTop - rise(), ...others.map((el) => el.offsetTop)) - needs.offsetTop - GAP;
  for (let i = 0; i < all.length - keep && room() < whole; i++) all[i].classList.add(SHED);
  // With every line gone, their sheet goes too.
  if (all.length && all.every((el) => el.classList.contains(SHED))) lines.classList.add(SHED);
  if (room() < whole) yak.classList.add(BARE);
  return `${Math.max(0, room())}px`;
}
