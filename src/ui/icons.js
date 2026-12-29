// Every icon in the UI goes through icon(name). Names map to emoji stand-ins until the
// custom set in public/icons/ exists. ICONS also records where each icon appears and its
// display size in px at 1080p (the overlay scales sizes with the window).
import { CATEGORIES, ANGLES, MODELS } from './content.js';
import { REACTION_GLYPH } from './tools/glyphs.js';

const I = (glyph, where, size = 16) => ({ glyph, where, size });

export const ICONS = {
  'press.techcrunchy': I('TC', 'TechCrunchy review logo', 32),
  'press.vergence': I('V', 'The Vergence review logo', 32),
  'press.hackerolds': I('HO', 'Hacker Olds review logo', 32),
  'press.wiredish': I('W', 'Wired-ish review logo', 32),
  'press.byteregister': I('BR', 'Byte Register review logo', 32),
  'press.desktopreview': I('DR', 'Desktop Review review logo', 32),
  'press.sharewarecircular': I('SC', 'The Shareware Circular review logo', 32),
  // bottom menu
  'menu.build': I('🔨', 'Bottom menu button', 30),
  'menu.staff': I('🧑‍💻', 'Bottom menu button', 30),
  'menu.marketing': I('📣', 'Bottom menu button', 30),
  'menu.models': I('🧠', 'Bottom menu button', 30),
  'menu.automation': I('🤖', 'Bottom menu button', 30),
  'era.classic': I('☕', 'Era emblem: arrival card and HUD', 24),
  'era.preinternet': I('🖥️', 'Era emblem: arrival card, HUD and office wall', 24),
  'era.dotcom': I('🌐', 'Era emblem: arrival card, HUD and office wall', 24),
  'era.web2': I('💬', 'Era emblem: arrival card, HUD and office wall', 24),
  'era.chatgbt': I('💬', 'Era emblem: arrival card and HUD', 24),
  'era.agents': I('🤖', 'Era emblem: arrival card and HUD', 24),
  'era.consolidation': I('🧲', 'Era emblem: arrival card and HUD', 24),
  'era.plateau': I('🏔️', 'Era emblem: arrival card and HUD', 24),
  'mail': I('✉️', 'Top bar mail button and the mail panel header', 24),
  'menu.policies': I('📜', 'Bottom menu button', 30),
  'menu.ops': I('🛡️', 'Bottom menu button', 30),
  'menu.office': I('🏢', 'Bottom menu button', 30),
  'menu.reports': I('📊', 'Bottom menu button', 30),
  // speed controls
  'speed.pause': I('❚❚', 'Top bar speed buttons', 16),
  'speed.play': I('▶', 'Top bar speed buttons', 16),
  'speed.fast': I('▶▶', 'Top bar speed buttons', 16),
  'speed.fastest': I('▶▶▶', 'Top bar speed buttons', 16),
  // arrows and glyphs
  'arrow.up': I('▲', 'MRR trend, active effects (green)', 12),
  'arrow.down': I('▼', 'MRR trend, active effects (red)', 12),
  'arrow.flat': I('•', 'MRR trend when flat', 12),
  'arrow.back': I('◀', 'Staff detail back button', 14),
  'sound.on': I('🔊', 'HUD mute button, sound on', 14),
  'sound.off': I('🔇', 'HUD mute button, muted', 14),
  expand: I('⤢', 'Yak maximize button', 12),
  'caret.down': I('▾', 'Chat header, expanded', 12),
  'caret.right': I('▸', 'Chat header, collapsed', 12),
  'sort.up': I('▲', 'Staff table sorted column', 10),
  'sort.down': I('▼', 'Staff table sorted column', 10),
  close: I('✕', 'Panel close button, crew chip remove', 16),
  check: I('✔', 'Picked team member, active policy, compliant badge', 12),
  cross: I('✖', 'Non-compliant badge', 12),
  star: I('★', 'Combo fit stars (Build)', 14),
  lock: I('🔒', 'Locked category/angle/size/channel/model/policy', 18),
  idea: I('💡', 'Decision popup header, leadership ideas', 24),
  decision: I('🗳️', 'Decision popup header', 24),
  settings: I('⚙️', 'Settings: top bar gear, title button, settings header', 16),
  continue: I('💾', 'Title: Continue button', 18),
  'save.export': I('📤', 'Title: Export on a save slot; Settings: Export a copy', 18),
  'save.import': I('📥', 'Title: Import a save', 18),
  gameover: I('🪦', 'Game over header when lost', 44),
  slot: I('🔲', 'Office: item slots chip', 12),
  research: I('🧰', 'Build: Internal tools tab', 16),
  path: I('🧭', 'Staff: career path badge and picker', 16),
  legend: I('🌟', 'Staff: Legend badge (level 20)', 14),
  'train.workshop': I('🛠️', 'Training program picker', 36),
  'train.conference': I('🎤', 'Training program picker', 36),
  'train.course': I('🎓', 'Training program picker', 36),
  'stat.features': I('🧱', 'Features and Building', 16),
  'stat.polish': I('🖌️', 'Polish and Craft', 16),
  'stat.reliability': I('🛡️', 'Reliability and Rigor', 16),
  'stat.novelty': I('💡', 'Freshness and Ideas', 16),
  'brand.yak': I('🐃', 'Yak logo in the chat header', 18),
  'brand.awayim': { ...I('', 'AwayIM hourglass buddy emblem', 18), svg: '<path d="M6 3h12v4l-5 5 5 5v4H6v-4l5-5-5-5z" fill="#ffe074" stroke="#493c0b" stroke-width="2"/><path d="M8 6h8l-4 4zm0 12 4-4 4 4z" fill="#96691b"/>' },
  'brand.hipcheck': { ...I('', 'HipCheck room emblem', 18), svg: '<path d="M3 4h18v13H10l-5 4v-4H3z" fill="#ecf8ff" stroke="#173b54" stroke-width="2"/><path d="m7 10 3 3 7-6" fill="none" stroke="#217b60" stroke-width="2.5"/>' },
  'brand.desknet': { ...I('', 'DeskNet terminal emblem', 18), svg: '<path d="M2 3h20v15H2zm5 18h10" fill="#14271c" stroke="#80df92" stroke-width="2"/><path d="m5 7 3 3-3 3m6 0h6" fill="none" stroke="#80df92" stroke-width="2"/>' },
  'bot.news': I('📰', 'Yak avatar for @newsbot', 13),
  'bot.build': I('🔧', 'Yak avatar for @buildbot', 13),
  'battery.low': I('🪫', 'Tired marker (energy at 40 or less), running-on-empty warnings', 14),
  'mic.off': I('🔇', 'Muted marker in the lockdown call grid', 14),
  home: I('🏠', 'Remote staff marker, video call grid', 14),
  'item.boombox': I('📻', 'Office build palette and the Marketing unlock note', 30),
  'item.couch': I('🛋️', 'Office build palette', 30),
  'item.foosball': I('⚽', 'Office build palette', 30),
  'item.ping_pong_table': I('🏓', 'Office build palette', 30),
  'item.desk': I('🪑', 'Office build palette', 30),
  'item.meeting_table': I('🤝', 'Office build palette', 30),
  'item.whiteboard': I('📋', 'Office build palette', 30),
  'item.water_cooler': I('🚰', 'Office build palette', 30),
  'item.plant': I('🌱', 'Office build palette', 30),
  'item.bookshelf': I('📚', 'Office build palette', 30),
  'item.espresso': I('☕', 'Office shop item card', 30),
  'item.plant_wall': I('🪴', 'Office shop item card', 30),
  'item.nap_pod': I('🛌', 'Office shop item card', 30),
  'item.arcade': I('🕹️', 'Office shop item card', 30),
  'item.standing_desk': I('🧍', 'Office shop item card', 30),
  'item.whiteboard_wall': I('📝', 'Office shop item card', 30),
  'item.library': I('📚', 'Office shop item card', 30),
  'item.monitoring_wall': I('🖥️', 'Office shop item card', 30),
  'item.noc': I('📟', 'Office shop item card', 30),
  'item.office_robot': I('🤖', 'Office shop item card', 30),
  'item.server_rack': I('🗄️', 'Office shop item card', 30),
  'item.dotcom_banner': { ...I('🗄️', 'Office shop item card', 30), alias: 'item.server_rack' },
  'item.disk_duplicator': I('🗄️', 'Office shop item card', 30),
  'item.retail_shelf': I('📚', 'Office shop item card', 30),
  'item.trophy_case': I('🏆', 'Office shop item card', 30),
  'item.fridge': { ...I('🧊', 'Office shop item card', 30), alias: 'item.water_cooler' },
  'research.eval_harness': I('🧪', 'Internal tools card', 26),
  'research.agent_sandbox': I('📦', 'Internal tools card', 26),
  'research.observability': I('🔭', 'Internal tools card', 26),
  'research.ci_cd': I('🔁', 'Internal tools card', 26),
  'research.design_system': I('🧩', 'Internal tools card', 26),
  'research.docs_culture': I('📖', 'Internal tools card', 26),
  'research.onboarding_kit': I('🧭', 'Internal tools card', 26),
  'research.red_team_suite': I('🥷', 'Internal tools card', 26),
  'research.squish': I('🗜️', 'Internal tools card', 26),
  'bot.pager': I('🚨', 'Yak avatar for @pagerbot', 13),
  'bot.vendor': I('🧠', 'Yak avatar for @vendorbot', 13),
  'bot.launch': I('🚀', 'Yak avatar for @launchbot and @shipbot', 13),
  'bot.hr': I('🎉', 'Yak avatar for @hr-bot', 13),
  'bot.awards': I('🏆', 'Yak avatar for @saasies', 13),
  'bot.office': I('🏢', 'Yak avatar for @officebot', 13),
  'bot.hn': I('💬', 'Yak avatar for @hackerspewsbot', 13),
  'bot.generic': I('🤖', 'Yak avatar for other bots', 13),
  hourglass: I('⏳', 'Decision choices with delayed effects, active effects list', 14),
  warn: I('⚠️', 'Warnings: compliance, hype ahead of quality', 14),
  // toasts
  'toast.info': I('💬', 'Toast, info tone', 18),
  'toast.good': I('✨', 'Toast, good tone', 18),
  'toast.warn': I('⚠️', 'Toast, warn tone (failed actions)', 18),
  'toast.bad': I('🔥', 'Toast, bad tone', 18),
  // left tray
  'tray.outage': I('🚨', 'Tray outage alert card', 16),
  'tray.project': I('🔨', 'Tray project progress card', 16),
  'tray.trend': I('📡', 'Tray market trend card', 16),
  'tray.effects': I('🌀', 'Tray active effects card header', 16),
  // moods
  'mood.ok': I('😊', 'Staff table, team picker, top bar', 16),
  'mood.coasting': I('😐', 'Staff table, team picker, top bar', 16),
  'mood.burnout': I('😵', 'Staff table, team picker', 16),
  'mood.away': I('🏖️', 'Staff table (on sabbatical)', 16),
  // sizes
  'size.small': I('🧁', 'Build size picker', 30),
  'size.medium': I('🎂', 'Build size picker', 30),
  'size.large': I('🏰', 'Build size picker', 30),
  // actions and concepts
  new: I('✨', 'Build tab: New Product', 16),
  project: I('🔨', 'Build tab: Projects, assignment text', 16),
  dice: I('🎲', 'Build: Suggest name button', 14),
  launch: I('🚀', 'Build: Start building button', 18),
  agentic: I('🤖', 'Agentic angle tag, AI copy pill, automation cost', 14),
  compliance: I('📜', 'Compliance-heavy category tag', 14),
  update: I('⬆️', 'Build: Update a product card', 16),
  migrate: I('🔁', 'Build and Models: migration', 16),
  refactor: I('🧹', 'Build: Refactor card', 16),
  craft: I('🪵', 'Build: Craft project card', 16),
  mentor: I('🎓', 'Staff: mentoring action, juniors mentored chip', 16),
  hardProblem: I('🧩', 'Staff: hard problem action', 16),
  oversight: I('👀', 'Staff and Automation: oversight', 16),
  sabbatical: I('🏖️', 'Staff: sabbatical action and assignment', 16),
  training: I('📚', 'Staff: training action', 16),
  letgo: I('👋', 'Staff: let go action', 16),
  team: I('👥', 'Staff: seats summary chip', 14),
  seat: I('🪑', 'Hire: seats chip', 14),
  'turn.left': I('↶', 'Camera turn button, left', 18),
  'turn.right': I('↷', 'Camera turn button, right', 18),
  refresh: I('🔄', 'Hire: next candidates chip', 14),
  hire: I('📨', 'Staff: Hire tab and button', 16),
  office: I('🏢', 'Hire: need more seats button, Office panel', 16),
  money: I('💵', 'Costs: models, automation, policies', 14),
  debt: I('🧠', 'Comprehension debt readouts', 14),
  pair: I('🤝', 'AI as Pair policy note', 14),
  policy: I('📜', 'Automation: Policies tab', 16),
  product: I('📦', 'Models: products using a model', 12),
  selfhost: I('🖥️', 'Models: self-hosted badge', 14),
  hype: I('🔥', 'Marketing: hype per week', 12),
  brand: I('💜', 'Marketing: brand per week', 12),
  wrapper: I('🌯', 'Marketing: "just a wrapper" warning', 16),
  marketer: I('📣', 'Marketing: marketers boosting', 14),
  humanCopy: I('✍️', 'Marketing: human-written copy', 14),
  clock: I('⏱', 'Marketing: campaign duration', 12),
  award: I('🏆', 'Award toasts', 18),
  security: I('🛡️', 'Ops: security posture', 16),
  audit: I('🔍', 'Ops: audit button', 16),
  consultants: I('🧑‍🚒', 'Ops: call consultants', 16),
  incident: I('🚨', 'Ops: incident log', 16),
  caught: I('🥅', 'Ops: incident caught by overseer', 14),
  rent: I('🧾', 'Office: rent', 14),
  chart: I('📈', 'Reports: charts', 16),
  // automation functions
  'fn.engineering': I('⌨️', 'Automation row', 20),
  'fn.support': I('🎧', 'Automation row', 20),
  'fn.sales': I('💼', 'Automation row', 20),
  'fn.marketing': I('✍️', 'Automation row', 20),
  'fn.qa': I('🧪', 'Automation row', 20),
  'fn.ops': I('🖥️', 'Automation row', 20),
  // marketing channels
  'channel.launch': I('🚀', 'Marketing channel card', 20),
  'channel.content': I('✍️', 'Marketing channel card', 20),
  'channel.producthunt': I('🎀', 'Marketing channel card', 20),
  'channel.community': I('💬', 'Marketing channel card', 20),
  'channel.ads': I('📣', 'Marketing channel card', 20),
  'channel.influencer': I('🤳', 'Marketing channel card', 20),
  'channel.conference': I('🎪', 'Marketing channel card', 20),
  'channel.enterprise': I('💼', 'Marketing channel card', 20),
  'channel.documentary': I('🎬', 'Marketing channel card', 20),
  'channel.big_game_ad': I('📺', 'Marketing channel card', 20),
  'channel.stadium': I('🏟️', 'Marketing channel card', 20),
};

// Yak reactions: the sim sends emoji; each maps to a glyph name.
for (const [emo, name] of Object.entries(REACTION_GLYPH)) ICONS[name] = I(/^[a-z_]+$/.test(emo) ? '🚫' : emo, 'Yak reaction pill', 12);
export const reactionIcon = (emo) => REACTION_GLYPH[emo] ?? null;

// Category icons come from the content data's stand-in emoji.
for (const c of CATEGORIES) ICONS[`cat.${c.id}`] = I(c.icon ?? '📦', 'Build category tile', 30);
// Approaches and model vendors, for the new product's pictures.
for (const a of ANGLES) ICONS[`angle.${a.id}`] = I(a.name[0], 'New product: approach picture', 44);
for (const m of MODELS) ICONS[`model.${m.id}`] = I(m.name[0], 'New product: model picture', 44);
for (const [id, emo] of [['everybody', '👥'], ['fans', '💗'], ['companies', '🏢']]) ICONS[`audience.${id}`] = I(emo, 'New product: who it is for', 56);

for (const [id, emo] of [['craft', '🛠️'], ['growth', '📈'], ['people', '🤝'], ['trust', '🛡️']]) {
  for (const n of [1, 2, 3]) ICONS[`ambition.${id}.${n}`] = I(emo, 'Ambition rung picture', 100);
}

const warned = new Set();

// Art from public/icons: manifest.json lists the sub-manifests to merge (glyphs, objects), each
// mapping an icon name to { file, size }. Until they load, and for names they do not cover,
// icon() shows the emoji stand-in; loading upgrades icons already on screen. Every name in the
// lists has a stand-in in ICONS, so an icon asked for before they load is still a known one.
const ART = new Map();
const BASE = `${import.meta.env?.BASE_URL ?? '/'}icons/`;

async function loadManifests() {
  try {
    const found = new Map();
    const root = await (await fetch(`${BASE}manifest.json`)).json();
    for (const inc of root.include ?? []) {
      const m = await (await fetch(`${BASE}${inc}`)).json();
      for (const [name, entry] of Object.entries(m)) found.set(name, entry);
    }
    for (const [name, entry] of Object.entries(root.icons ?? {})) found.set(name, entry);
    // Filled in one go: an icon made while the lists load must not take an earlier list's drawing, since a
    // drawn icon is left as it is.
    for (const [name, entry] of found) ART.set(name, entry);
    // Historical stand-ins share existing art until their own manifest entry is supplied.
    for (const [name, def] of Object.entries(ICONS)) if (!ART.has(name) && def.alias && ART.has(def.alias)) ART.set(name, ART.get(def.alias));
  } catch {
    return;
  }
  for (const el of document.querySelectorAll('.ic[data-icon]:not([data-art])')) fill(el, el.dataset.icon);
  window.dispatchEvent(new CustomEvent('hitl:icons'));
}
if (typeof window !== 'undefined' && typeof fetch === 'function') loadManifests();

const SVGNS = 'http://www.w3.org/2000/svg';

// Inner markup of each glyph file, fetched once; icons drawn before it arrives are refilled.
const svgText = new Map();
const svgLoading = new Set();
function loadSvg(file) {
  if (svgLoading.has(file) || typeof fetch !== 'function') return;
  svgLoading.add(file);
  fetch(`${BASE}${file}`).then((r) => r.text()).then((txt) => {
    const m = /<svg[^>]*>([\s\S]*)<\/svg>/.exec(txt);
    if (!m) return;
    svgText.set(file, m[1].replace(/\sid="g"/, ''));
    for (const el of document.querySelectorAll('.ic[data-art]')) {
      if (ART.get(el.dataset.icon)?.file === file && el.querySelector('use')) fill(el, el.dataset.icon);
    }
  }).catch(() => {});
}

function fill(el, name) {
  const art = ART.get(name);
  if (!art && ICONS[name]?.svg) {
    const svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = ICONS[name].svg;
    el.replaceChildren(svg);
    return;
  }
  if (!art) {
    el.textContent = ICONS[name]?.glyph ?? '❔';
    return;
  }
  el.dataset.art = '1';
  el.textContent = '';
  if (art.file.endsWith('.svg')) {
    // Glyphs are inlined: an external <use> whose currentColor changes (a speed button turning on
    // or off) can stop repainting in Chrome and show an empty box.
    const svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const markup = svgText.get(art.file);
    if (markup) svg.innerHTML = markup;
    else {
      const use = document.createElementNS(SVGNS, 'use');
      use.setAttribute('href', `${BASE}${art.file}#g`);
      svg.append(use);
      loadSvg(art.file);
    }
    el.append(svg);
  } else {
    const img = document.createElement('img');
    img.src = `${BASE}${art.file}`;
    img.alt = '';
    img.draggable = false;
    el.append(img);
  }
}

export function icon(name, { size, title } = {}) {
  const def = ICONS[name];
  if (!def && !ART.has(name) && !warned.has(name)) {
    warned.add(name);
    if (!location.search.includes('snap')) console.warn(`Unknown icon name: ${name}`);
  }
  const px = size ?? def?.size ?? ART.get(name)?.size ?? 16;
  const el = document.createElement('span');
  el.className = 'ic';
  el.style.setProperty('--is', String(px / 16));
  el.dataset.icon = name;
  fill(el, name);
  if (title) el.dataset.tip = title;
  return el;
}

// Names in the registry that still fall back to an emoji.
export function iconFallbacks() {
  return Object.keys(ICONS).filter((n) => !ART.has(n) && !ICONS[n].svg);
}
