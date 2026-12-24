// Where the game's interface puts what a driving tool reads or presses, so a tool need not know the
// markup. Selectors that match nothing are harmless.
// A tool hands these to its page with page.addInitScript(SURFACES_INSTALL).
export const SURFACES = {
  // A question that stops the week: the question card, or the decision card a few events still use.
  // A company-sized card needs a choice and then `agree`.
  question: '.modal.decision, .nx-card',
  // Every choice on the card, so a choice's place in the list is its number; `unavailable` marks the
  // greyed-out ones among them.
  choice: '.modal.decision button.choice, .nx-card button.nx-choice',
  unavailable: '.unavail, .nx-off',
  agree: '.nx-card .nx-agree',
  // A small question asked in the chat while time runs, and its replies.
  smallQuestion: '.nx-small',
  smallReply: '.nx-small .nx-reply button',
  // The game's news and the chat's lines.
  news: '.nx-line.nx-news',
  chatLine: '.nx-line:not(.nx-news)',
  tip: '.nx-tip',
  // Buttons that bring up the whole chat, and the inbox.
  openChat: 'button.ymark, .nx-yakhead button',
  mail: 'button.mailbtn, button.nx-mail',
};

// The panels a menu step opens.
export const MENUS = ['build', 'staff', 'office', 'reports', 'marketing', 'policies', 'ops', 'models', 'automation'];

// The menu bar's keys carry no id, only their word.
export const MENU_KEYS = { build: 'Products', staff: 'People', office: 'Office', reports: 'Company', models: 'AI' };

// The panels with no key of their own: each is a tab in another key's panel.
export const SECTION_OF = { marketing: 'build', ops: 'build', policies: 'reports', automation: 'models' };

// Open a menu's panel as a player does: its tab if a panel holding it is up (the key would shut that
// panel), otherwise the key and then the tab. `press` clicks or taps a locator.
export async function openMenu(page, id, press) {
  const tab = page.locator(`.panel-sections button[data-section="${id}"]`).filter({ visible: true }).first();
  if (await tab.count()) return press(tab);
  await press(page.locator('.nx-menu .nx-item').filter({ hasText: MENU_KEYS[SECTION_OF[id] ?? id] }).filter({ visible: true }).first());
  if (SECTION_OF[id]) await press(tab);
}

export const SURFACES_INSTALL = `window.__uiSurfaces = ${JSON.stringify(SURFACES)};`;
