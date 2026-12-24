// What the stylesheets need to know about the layer as a whole, kept as classes on it. A :has() rule
// rooted on the layer makes the browser restyle far more of the page on every change inside it.
const FLAGS = Object.entries({
  's-drawer': ':scope > .panel-wrap > .panel, :scope > .modal-back.generic',
  's-capshow': ':scope > .moment-cap.show',
  's-spotcap': ':scope > .moment-cap.spot.show',
  's-small': '.hud[data-size="small"]',
  's-building': '.hud.hud-building',
  's-building-desktop': '.hud.hud-building[data-size="desktop"]',
  's-building-small': '.hud.hud-building[data-size="small"]',
  's-building-phone': '.hud.hud-building[data-size="phone"]',
  's-cmp': '.hud-cmp',
  's-redline': '.hud-redline:not([hidden])',
  's-needsopen': '.hud-needs:not([hidden]):not(.hud-folded)',
  's-smallopen': '.hud-small-open',
  's-smallopen-phone': '.hud[data-size="phone"] .hud-small-open',
  's-smallcard': '.hud:not([data-size="desktop"]) .hud-small:not([hidden])',
  's-unread': '.hud-line.hud-kept:not(.hud-read)',
});

export function watchStateClasses(layer) {
  // Written only on a change: a write is a mutation the watcher would hear again.
  const set = (el, name, on) => { if (el.classList.contains(name) !== on) el.classList.toggle(name, on); };
  const sync = () => {
    for (const [name, selector] of FLAGS) set(layer, name, layer.querySelector(selector) !== null);
    for (const back of layer.querySelectorAll(':scope > .modal-back')) set(back, 's-launch', back.querySelector(':scope > .modal.launch') !== null);
  };
  // The callback runs before the next paint, so a rule never shows a frame late.
  const watcher = new MutationObserver((records) => {
    if (records.some((r) => r.type === 'childList' || r.target !== layer)) sync();
  });
  watcher.observe(layer, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'hidden', 'data-size'] });
  sync();
}
