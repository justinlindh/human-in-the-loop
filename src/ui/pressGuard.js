// A press counts only for what it began on. A touch browser hit-tests the tap where the finger lifts, so a
// finger that went down on the office would otherwise answer a card that opened under it in between.
const CONTROL = 'button, [role="button"], input, select, textarea, label, a';

// Guards every press that lands inside `root`. Returns a function that removes the guard.
export function guardPresses(root, win = window) {
  // The elements under the pointer when it went down, kept as they stood: the content may be redrawn since.
  let began = null;
  const down = (e) => { if (e.isPrimary !== false) began = e.composedPath(); };
  const check = (e) => {
    // A click from a key or from code has no press behind it.
    if (!began || !e.detail || !root.contains(e.target)) return;
    const hit = e.target.closest?.(CONTROL) ?? e.target;
    if (began.includes(hit) || [...(hit.labels ?? [])].some((l) => began.includes(l))) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  // mousedown too: it is what would give the control the focus, and light it.
  const types = [['pointerdown', down], ['mousedown', check], ['click', check]];
  for (const [type, fn] of types) win.addEventListener(type, fn, true);
  return () => { for (const [type, fn] of types) win.removeEventListener(type, fn, true); };
}
