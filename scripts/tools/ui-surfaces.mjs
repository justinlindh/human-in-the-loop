// Where the game's two interfaces (today's, and ?ui=next) put what a driving tool reads or presses, so a
// tool works against either without asking which is up. Selectors that match nothing are harmless.
// A tool hands these to its page with page.addInitScript(SURFACES_INSTALL).
export const SURFACES = {
  // A question that stops the week. The company-sized one in ?ui=next needs a choice and then `agree`.
  question: '.modal.decision, .nx-card',
  // Every choice on the card, so a choice's place in the list is its number; `unavailable` marks the
  // greyed-out ones among them.
  choice: '.modal.decision button.choice, .nx-card button.nx-choice',
  unavailable: '.unavail, .nx-off',
  agree: '.nx-card .nx-agree',
  // A small question asked in the chat while time runs, and its replies.
  smallQuestion: '.nx-small',
  smallReply: '.nx-small .nx-reply button',
  // The game's news and the chat's lines, which ?ui=next shows where today's has toasts and posts.
  news: '.nx-line.nx-news',
  chatLine: '.nx-line:not(.nx-news)',
  tip: '.nx-tip',
  // Buttons that bring up the whole chat, and the inbox.
  openChat: 'button.ymark, .nx-yakhead button',
  mail: 'button.mailbtn, button.nx-mail',
};

// The menus of today's bar.
export const MENUS = ['build', 'staff', 'office', 'reports', 'marketing', 'policies', 'ops', 'models', 'automation'];

// ?ui=next's menu keys carry no id, only their word. The other menus of today's bar have no key there.
export const NEXT_MENUS = { build: 'Products', staff: 'People', office: 'Office', reports: 'Company', models: 'AI' };

// The button that opens a menu, on whichever bar is on screen.
export function menuButton(page, id) {
  const old = page.locator(`button.mbtn[data-menu="${id}"]`);
  const next = NEXT_MENUS[id] ? old.or(page.locator('.nx-menu .nx-item').filter({ hasText: NEXT_MENUS[id] })) : old;
  return next.filter({ visible: true }).first();
}

export const SURFACES_INSTALL = `window.__uiSurfaces = ${JSON.stringify(SURFACES)};`;
