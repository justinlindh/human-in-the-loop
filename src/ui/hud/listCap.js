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
