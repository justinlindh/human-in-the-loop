// What the stylesheets need to know about the layer as a whole, kept as classes on it. A :has() rule
// rooted on the layer makes the browser restyle far more of the page on every change inside it.
const FLAGS = Object.entries({
  's-drawer': ':scope > .panel-wrap > .panel, :scope > .modal-back.generic',
  's-inc': ':scope > .inccard',
  's-capshow':':scope > .moment-cap.show',
  's-spotcap': ':scope > .moment-cap.spot.show',
  's-small': '.nx[data-size="small"]',
  's-building': '.nx.nx-building',
  's-building-desktop': '.nx.nx-building[data-size="desktop"]',
  's-building-small': '.nx.nx-building[data-size="small"]',
  's-building-phone': '.nx.nx-building[data-size="phone"]',
  's-cmp': '.nx-cmp',
  's-redline': '.nx-redline:not([hidden])',
  's-needsopen': '.nx-needs:not([hidden]):not(.nx-folded)',
  's-smallopen': '.nx-small-open',
  's-smallopen-phone': '.nx[data-size="phone"] .nx-small-open',
  's-smallcard': '.nx:not([data-size="desktop"]) .nx-small:not([hidden])',
  's-unread': '.nx-line.nx-kept:not(.nx-read)',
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
