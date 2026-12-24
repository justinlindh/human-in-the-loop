// Where the game's interface puts what a driving tool reads or presses, so a tool need not know the
// markup. Selectors that match nothing are harmless.
// A tool hands these to its page with page.addInitScript(SURFACES_INSTALL).
export const SURFACES = {
  // A question that stops the week: the question card, or the decision card a few events still use.
  // A company-sized card needs a choice and then `agree`.
  question: '.modal.decision, .hud-card',
  // Every choice on the card, so a choice's place in the list is its number; `unavailable` marks the
  // greyed-out ones among them.
  choice: '.modal.decision button.choice, .hud-card button.hud-choice',
  unavailable: '.unavail, .hud-off',
  agree: '.hud-card .hud-agree',
  // A small question asked in the chat while time runs, and its replies.
  smallQuestion: '.hud-small',
  smallReply: '.hud-small .hud-reply button',
  // The game's news and the chat's lines.
  news: '.hud-line.hud-news',
  chatLine: '.hud-line:not(.hud-news)',
  tip: '.hud-tip',
  // Buttons that bring up the whole chat, and the inbox.
  openChat: 'button.ymark, .hud-yakhead button',
  mail: 'button.mailbtn, button.hud-mail',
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
  await press(page.locator('.hud-menu .hud-item').filter({ hasText: MENU_KEYS[SECTION_OF[id] ?? id] }).filter({ visible: true }).first());
  if (SECTION_OF[id]) await press(tab);
}

export const SURFACES_INSTALL = `window.__uiSurfaces = ${JSON.stringify(SURFACES)};`;
