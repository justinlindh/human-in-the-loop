// Which press sound a cue turns into: the deeper one when the button being pressed is a yellow one.
const MAIN = '.btn:where(.go:not(.small), .primary:not(.small), .main), .hud-btn.hud-turn';

let pressed = null;

export function watchPresses(win = window) {
  win.addEventListener('click', (e) => {
    pressed = e.target?.closest?.('button') || null;
    // Cleared after the click's handlers have run, so a later keyboard or timed cue is not tied to it.
    win.setTimeout(() => { pressed = null; }, 0);
  }, true);
}

export function pressCue(name) {
  if (name !== 'click' && name !== 'confirm') return name;
  return pressed?.matches(MAIN) ? 'pressMain' : 'press';
}
