import { h, setText, setWidth, setClass, fmtMoney, fmtNum, dateOf, calendarDate, toggleClass } from '../dom.js';
import { CATEGORIES, ANGLES, MODELS, B, MODEL, CATEGORY, ROLES, trendMult, trendPct } from '../content.js';
import { portrait, liveView, stars, ideaBy, tabs, confirmButton, moodFace } from '../widgets.js';
import { faceOf } from './peopleList.js';
import { icon } from '../icons.js';
import { researchView } from './research.js';
import { ERA, agentsHere } from '../v2content.js';
import { STATS } from '../stats.js';
import { picker, personOption } from '../picker.js';
import { openStaffUp, staffUpPool, leavesNoMaintenance, NO_MAINTENANCE_NOTE } from './bulkAssign.js';
import { createSquadStrip, commitPlan } from '../squadPick.js';
import { openAddPeople } from './addPeople.js';
import { pictureView } from './newPictures.js';
import { fillInProduct } from '../../sim/fill-in.js';
import { priceOf } from '../price.js';
import { brokenTime, marketSize } from '../../sim/products.js';
import { categoryOutlook } from '../../sim/market.js';
import { modelCostPerCustomer } from '../../sim/economy.js';
import { compatibilityMult } from '../../sim/web2.js';
import { WEB2_COPY } from '../../data/early-eras.js';
import { y2kProjectOpen, y2kSeason } from '../../sim/y2k.js';
import { Y2K_PROJECT } from '../../data/y2k.js';
import { hasInventory } from './inventory.js';
import { liveOnes, productList } from './yourProducts.js';
import { projectLabel, KIND_LABEL, isAvailable, assignmentText, doingText, suggestName, automatedProject, NAME_MAX } from './common.js';
import { testWork, testWait } from '../firstTest.js';

// Product stats as the player sees them (New ideas are stored as novelty).
export const STAT_INFO = STATS.map((s) => ({ id: s.id, name: s.product, color: s.color, icon: s.icon }));

const SIZE_INFO = { small: { name: 'Small' }, medium: { name: 'Medium' }, large: { name: 'Large' } };

export function buildPanel(ctx, arg) {
  let tab = arg?.projectId || arg?.productId ? 'projects' : 'new';
  const form = { name: suggestName(null, ctx.getState().era.id, ctx.getState().seed), category: null, angle: null, model: 'chatgbt', size: 'small', team: null };
  let getPlan = null; // the team picker's plan for confirming: squads to post and people to assign
  // A starter preset: fields plus the founders as the team.
  const preset = arg?.preset ?? null;
  if (preset) {
    const s0 = ctx.getState();
    if (s0.market.unlockedCategories.includes(preset.category)) form.category = preset.category;
    if (s0.market.unlockedAngles.includes(preset.angle)) form.angle = preset.angle;
    form.model = preset.model ?? form.model;
    form.size = preset.size ?? form.size;
    form.name = suggestName(form.category, ctx.getState().era.id, ctx.getState().seed);
    form.team = new Set(s0.staff.filter((p) => p.founder && isAvailable(p)).map((p) => p.id));
  }

  // In the new interface the first tab lists the products once there is one; the form is a press from there.
  const hasProducts = () => liveOnes(ctx.getState()).length > 0;
  let asked = !!preset || arg?.view === 'new' || !hasProducts();
  const listing = () => !!ctx.closeDrawer && !asked && hasProducts();
  const t = tabs([{ id: 'new', icon: 'new', label: 'New Product' }, { id: 'projects', icon: 'project', label: 'Projects' }, { id: 'research', icon: 'research', label: 'Internal tools' }], tab, (id) => { tab = id; asked = !hasProducts(); t.set(id); render(); });
  const u0 = ctx.getState().unlocks;
  if (u0 && !u0.research) { t.setHidden('research', true); if (tab === 'research') { tab = 'new'; t.set(tab); } }
  let focusProject = arg?.projectId ?? null;
  const host = h('div');
  const inventoryLink = h('button.btn.inventory-link', { onclick: () => ctx.open('reports', { tab: 'inventory' }) }, 'Inventory and box sales: open Reports');

  const newView = liveView(
    (s) => [form.category, form.angle, form.model, form.size, s.market.unlockedCategories.join(), s.market.unlockedAngles.join(),
      Object.values(s.models).map((m) => `${m.available}${m.deprecated}${m.capability}`).join(), s.officeStage, s.era?.id,
      priceOf(s, CATEGORIES[0].id).text,
      s.staff.map((p) => `${p.id}${faceOf(p)}${p.assignment.type}${p.assignment.targetId}`).join(), s.outage?.responderIds?.join()].join('|'),
    (s, bind) => renderNew(s, bind));

  const projView = liveView(
    (s) => [y2kSeason(s), s.flags.y2k?.contracts, s.projects.map((j) => `${j.id}${j.userTest?.fixed ?? ''}`).join(), (s.squads ?? []).map((q) => `${q.name}${q.posting.type}${q.posting.targetId}`).join(), s.staff.map((p) => `${p.id}${p.assignment.type}${p.assignment.targetId}${faceOf(p)}`).join(),
      s.products.map((p) => `${p.id}${p.killed}${p.migrationDueWeek}${p.version}${p.score}`).join(), s.unlocks?.marketing].join('|'),
    (s, bind) => renderProjects(s, bind));

  // Starting research jumps to its project card so the player can add a team.
  const resView = researchView(ctx, { onStarted: (projectId) => { focusProject = projectId; tab = 'projects'; t.set(tab); render(); } });
  const listView = liveView(
    (s) => liveOnes(s).map((p) => `${p.id}${p.name}${p.version}${p.score}`).join(),
    (s, bind) => productList(ctx, s, bind, () => { asked = true; render(); }));
  const viewFor = () => (tab === 'new' ? (listing() ? listView : newView) : tab === 'research' ? resView : projView);
  const back = h('button.btn.small.yp-back', { type: 'button', onclick: () => { asked = false; render(); } }, '‹ Your products');
  const firstTab = () => t.setLabel('new', ctx.closeDrawer && hasProducts() ? 'Your products' : 'New Product');

  // The new screen keeps its room for the pictures, so the inventory key waits on the Projects tab.
  function inventoryHidden(s) { return !hasInventory(s) || (!!ctx.closeDrawer && tab === 'new' && !listing()); }

  function render() {
    firstTab();
    const view = viewFor();
    inventoryLink.hidden = inventoryHidden(ctx.getState());
    back.hidden = !(ctx.closeDrawer && tab === 'new' && view === newView && hasProducts());
    // The list leads with the money; the way to the inventory follows it.
    host.replaceChildren(...(view === listView ? [view.el, inventoryLink] : [back, inventoryLink, view.el]));
    viewFor().update(ctx.getState(), true);
    if (tab === 'projects' && focusProject) {
      const card = host.querySelector(`[data-project="${focusProject}"]`);
      if (card) { card.classList.add('focus'); card.scrollIntoView({ block: 'nearest' }); card.querySelector('.addsel')?.focus(); }
      focusProject = null;
    }
  }

  function refreshNew() { newView.update(ctx.getState(), true); }

  function renderNew(s, bind) {
    const year = calendarDate(s).year;
    if (!form.team) {
      // Builders who are free, plus the founders; with nobody like that, whoever is idle.
      const free = (p) => isAvailable(p) && (p.assignment.type === 'idle' || (p.founder && p.assignment.type !== 'project'));
      const builders = s.staff.filter((p) => free(p) && (p.role === 'engineer' || p.role === 'designer' || p.founder));
      form.team = new Set((builders.length ? builders : s.staff.filter((p) => isAvailable(p) && p.assignment.type === 'idle')).map((p) => p.id));
    }
    for (const id of [...form.team]) if (!s.staff.some((p) => p.id === id && isAvailable(p))) form.team.delete(id);
    // The new interface's form arrives filled in; what the player or a preset chose stands.
    if (ctx.closeDrawer && !form.category && !form.angle) {
      const fill = fillInProduct(s);
      Object.assign(form, { category: fill.category, angle: fill.angle, size: fill.size, model: fill.model ?? form.model });
      form.name = suggestName(form.category, s.era?.id, s.seed);
      form.namedFor = form.category;
    }
    // A suggested name follows the kind of app until the player types one of their own.
    if (ctx.closeDrawer && !form.typed && form.namedFor !== form.category) {
      form.name = suggestName(form.category, s.era?.id, s.seed);
      form.namedFor = form.category;
    }
    if (!s.models[form.model]?.available || s.models[form.model]?.deprecated) form.model = MODELS.find((m) => s.models[m.id]?.available && !s.models[m.id]?.deprecated)?.id ?? form.model;

    // Name
    const nameInput = h('input.text', { value: form.name, maxlength: NAME_MAX, placeholder: 'Product name', title: `Up to ${NAME_MAX} characters`, oninput: (e) => { form.name = e.target.value; form.typed = true; newView.update(ctx.getState()); } });
    const nameRow = h('div.row', null, nameInput,
      h('button.btn.small', { onclick: () => { form.name = suggestName(form.category, ctx.getState().era.id, ctx.getState().seed); form.typed = false; nameInput.value = form.name; newView.update(ctx.getState()); }, title: 'Suggest a name' }, icon('dice'), ' Suggest'));

    if (ctx.closeDrawer) return byPicture(s, bind, nameRow);

    // Category grid
    const catGrid = h('div.tiles.cats');
    // In an early chapter the grid shows what is open and what the next chapter opens, each locked tile saying
    // when; from Classic on it is every category, dated by year.
    for (const { id, unlocked, arrives } of categoryOutlook(s)) {
      const c = CATEGORIES.find((x) => x.id === id);
      if (!c) continue;
      const lockText = /^\d{4}$/.test(arrives) ? `Unlocks in ${arrives}` : `Arrives ${arrives?.charAt(0).toLowerCase()}${arrives?.slice(1)}`;
      const tile = h('button.tile', {
        disabled: !unlocked,
        title: unlocked ? `${c.name}: ${form.angle === 'boxed' ? `${fmtMoney(B.preinternet.price)}/box` : `$${c.price}/customer/month`}, ${fmtNum(marketSize(s, c.id))} potential customers today${c.compliance ? '. Compliance-heavy.' : ''}` : lockText,
        onclick: () => { form.category = c.id; refreshNew(); },
      },
      h('span.ti', null, icon(unlocked ? `cat.${c.id}` : 'lock')),
      h('span.tn', { text: c.name }),
      h('span.ts.num', { text: unlocked ? form.angle === 'boxed' ? `${fmtMoney(B.preinternet.price)}/box` : `$${c.price}/mo${s.era.id === 'preinternet' ? ' service' : ''}` : arrives }),
      c.compliance && unlocked ? h('span.tag', { title: 'Compliance-heavy' }, icon('compliance')) : null,
      unlocked ? trendBadge(trendMult(s, 'category', c.id)) : null);
      toggleClass(tile, 'on', form.category === c.id);
      toggleClass(tile, 'locked', !unlocked);
      catGrid.append(tile);
    }

    // Angle grid, with stars for combos you have already discovered in this category.
    // With eras, an angle stays hidden until its era arrives.
    const lockText = (a) => (a.era ? `Arrives with ${ERA[a.era]?.name ?? a.era}` : `Unlocks in ${a.unlockYear}`);
    const angGrid = h('div.tiles.angles');
    for (const a of ANGLES) {
      const unlocked = s.market.unlockedAngles.includes(a.id);
      if (!unlocked && a.era) continue;
      const fit = form.category ? s.discoveredCombos?.[`${form.category}:${a.id}`] : undefined;
      const credit = form.category ? ideaBy(s, `${form.category}:${a.id}`) : null;
      const tile = h('button.tile.wide', {
        disabled: !unlocked,
        title: unlocked ? a.blurb : lockText(a),
        onclick: () => { form.angle = a.id; refreshNew(); },
      },
      h('span.tn', null, unlocked ? null : icon('lock', { size: 13 }), unlocked ? a.name : ` ${a.name}`),
      h('span.tb', { text: unlocked ? a.blurb : lockText(a) }),
      h('span.tf', null, fit !== undefined ? stars(fit) : h('span.faint', { text: form.category && unlocked ? '? fit' : '' }),
        credit ? h('span.pill.good', null, icon('idea', { size: 12 }), ` ${credit}`) : null,
        a.agentic && unlocked ? h('span.tag', { title: 'Agentic: people have to check it' }, icon('agentic')) : null,
        unlocked ? trendBadge(trendMult(s, 'angle', a.id)) : null));
      toggleClass(tile, 'on', form.angle === a.id);
      toggleClass(tile, 'locked', !unlocked);
      angGrid.append(tile);
    }

    // Model cards, only for AI angles (pre-AI approaches have no model).
    const hasEras = !!s.era;
    const needsModel = modelNeeded();
    const cat = CATEGORY[form.category];
    const modelGrid = h('div.tiles.models');
    for (const m of MODELS) {
      const ms = s.models[m.id] ?? {};
      const ok = ms.available && !ms.deprecated;
      const warn = cat?.compliance && !m.complianceOk;
      const bar = (label, v, color) => h('div.mstat', null, h('span', { text: label }), h('div.bar', null, h('i', { style: { width: `${Math.round(v * 100)}%`, background: color } })));
      const card = h('button.tile.model', {
        disabled: !ok,
        style: { '--mc': m.color },
        title: m.blurb,
        onclick: () => { form.model = m.id; refreshNew(); },
      },
      h('span.mhead', null, h('span.tn', { text: m.name }), h('span.ts.num', { text: `v${ms.version ?? 1}` })),
      bar('Brains', (ms.capability ?? m.capability) / 100, '#4f8cff'),
      bar('Guardrails', m.guardrails, '#34c38f'),
      bar('Trust', m.trust, '#9b6bff'),
      h('span.mfoot', null,
        h('span.num', { text: `$${modelCostPerCustomer(s, m.id).toFixed(2)}/cust`, title: 'Model cost per customer per month' }),
        h('span', { class: m.complianceOk ? 'pill good' : 'pill bad', title: m.complianceOk ? 'Passes enterprise compliance' : 'Enterprise buyers in compliance-heavy categories will balk' }, icon(m.complianceOk ? 'check' : 'cross'), m.complianceOk ? ' Compliant' : ' Compliance')),
      !ok ? h('span.lockover', null, ms.deprecated ? 'Deprecated' : icon('lock'), ms.deprecated ? null : ` ${m.releaseYear ?? ''}`) : null,
      warn ? h('span.warnover', null, icon('warn', { size: 12 }), ' Compliance penalty here') : null);
      toggleClass(card, 'on', form.model === m.id);
      modelGrid.append(card);
    }

    // Size
    const sizeRow = h('div.row.sizes');
    for (const [id, sz] of Object.entries(B.sizes)) {
      const locked = s.officeStage < (sz.minStage ?? 0);
      const pts = Math.round(sz.points * (1 + (B.pointsGrowthPerYear ?? 0.1) * dateOf(s.week).yearIndex) * compatibilityMult(s, form.angle));
      const btn = h('button.tile.size', {
        disabled: locked,
        title: locked ? 'Needs a bigger office' : `${pts} work points to finish`,
        onclick: () => { form.size = id; refreshNew(); },
      }, h('span.ti', null, icon(locked ? 'lock' : `size.${id}`)), h('span.tn', { text: SIZE_INFO[id].name }),
      h('span.ts.num', { text: locked ? 'Office Floor' : `${fmtMoney(sz.cost)} · ${pts} pts` }));
      toggleClass(btn, 'on', form.size === id);
      sizeRow.append(btn);
    }

    // Team picker
    const { avail, countEl, strip, team } = teamPicker(s);

    // Summary and start
    const size = B.sizes[form.size];
    const cashAfter = h('span.num');
    const { startBtn, note, maintNote } = startParts(bind);
    bind((st) => {
      setText(cashAfter, fmtMoney(st.cash - size.cost));
      setClass(cashAfter, `num ${st.cash - size.cost < 0 ? 'bad-t' : ''}`);
    });
    const fit = form.category && form.angle ? s.discoveredCombos?.[`${form.category}:${form.angle}`] : undefined;
    const summary = h('div.card.summary', null,
      h('div.sumrow', null, h('span', { text: 'Cost' }), h('b.num', { text: fmtMoney(size.cost) })),
      h('div.sumrow', null, h('span', { text: 'Cash after' }), cashAfter),
      h('div.sumrow', null, h('span', { text: 'Combo' }), fit !== undefined ? stars(fit) : h('span.faint', { text: form.category && form.angle ? 'Unknown. Ship to find out!' : '...' })),
      ideaBy(s, `${form.category}:${form.angle}`) ? h('div.sumrow', null, h('span', { text: 'From' }), h('b', { text: ideaBy(s, `${form.category}:${form.angle}`) })) : null,
      startBtn, note);

    return h('div.buildgrid', null,
      h('div.buildmain', null,
        pickGuide(s),
        preset ? starterHint() : null,
        h('div.section', null, h('h3', null, '1. Name'), nameRow),
        h('div.section', null, h('h3', null, '2. Category', h('span.aside', { text: form.angle === 'boxed' ? 'price per box' : 'price per customer per month' })), catGrid),
        h('div.section', null, h('h3', null, `3. ${!hasEras ? 'AI angle' : ANGLES.some((a) => a.ai && s.market.unlockedAngles.includes(a.id)) ? 'Angle' : 'Approach'}`, h('span.aside', null, icon('star', { size: 12 }), ' = combos you have launched')), angGrid),
        needsModel ? h('div.section', null, h('h3', null, '4. Model vendor'), modelGrid) : null,
        h('div.section', null, h('h3', null, `${needsModel ? 5 : 4}. Size`), sizeRow,
          compatibilityMult(s, form.angle) > 1 ? h('div.small.legacy-compat', { text: `Internet Exploder 6 compatibility: +${Math.round((compatibilityMult(s, form.angle) - 1) * 100)}% work included. A present senior Legacy Whisperer reduces the extra work. Senior engineers earn it after ${B.web2.legacyLaunches} contributed compatible launches, with a free trait slot. The estimate locks when you start.` }) : null)),
      h('div.buildside', null,
        h('div.section', null, h('h3', null, `${needsModel ? 6 : 5}. Team`, countEl), avail.length ? strip.el : null, avail.length ? team : h('div.empty', { text: 'Everyone is away.' }),
          maintNote,
          h('div.small.muted.teamhint', { text: 'Stronger people make a better product. More people make it faster.' })),
        summary));
  }

  const starterHint = () => h('div.starterhint', null, icon('idea', { size: 18 }), h('span', { text: 'A good first product is picked for you: Email × Summarizer on ChatGBT, small, with both founders. Great combos earn stars once they launch. Press Start building, or change anything.' }));

  function byPicture(s, bind, nameRow) {
    const { avail, strip, team } = teamPicker(s);
    const { startBtn, note, maintNote } = startParts(bind, { quiet: true });
    return h('div', null, preset ? starterHint() : null, pictureView({
      s, bind, form, refresh: refreshNew, modelNeeded: modelNeeded(), nameRow, startBtn, note, maintNote, blocker,
      // Who builds it with nobody picked, or nothing where picking somebody is the only way to start.
      standIn: (st) => (blocker(st) ? null : agentsHere(st) ? 'agents' : 'automation'),
      team: h('div', null, avail.length ? strip.el : null, avail.length ? team : h('div.empty', { text: 'Everyone is away.' })),
    }));
  }

  // Start building, why it can't, and what nobody on maintenance would mean.
  function startParts(bind, { quiet = false } = {}) {
    const startBtn = h('button.btn.go.big', { onclick: () => start() }, icon('launch'), ' Start building');
    const note = h('div.faint.small');
    // Always laid out, so Start building stays put when the warning comes and goes.
    const maintNote = h('div.small.sumaint', { text: NO_MAINTENANCE_NOTE });
    bind((st) => {
      maintNote.style.visibility = leavesNoMaintenance(st, form.team) ? '' : 'hidden';
      const reason = blocker(st);
      startBtn.disabled = !!reason;
      const solo = !reason && form.team.size === 0;
      setClass(note, reason ? 'small bad-t blockwhy' : solo ? 'small good-t blockwhy' : 'faint small');
      // The slots already say what is being started.
      setText(note, reason ?? (solo ? `${agentsHere(st) ? 'Agents' : 'Automation'} will build this` : quiet ? '' : `${CATEGORY[form.category]?.name} × ${ANGLES.find((a) => a.id === form.angle)?.name}${modelNeeded() ? ` on ${MODEL[form.model]?.name}` : ''}`));
    });
    return { startBtn, note, maintNote };
  }

  function teamPicker(s) {
    const team = h('div.picker');
    const avail = s.staff.filter(isAvailable);
    const countEl = h('span.aside');
    const rows = new Map(); // staff id -> { row, tag }
    // A squad chip and a row tap share form.team; this redraws the rows, the count and the chips from it.
    function refreshTeam() {
      for (const [id, r] of rows) {
        toggleClass(r.row, 'on', form.team.has(id));
        setText(r.tag, strip.squadOf(id)?.name ?? '');
      }
      setText(countEl, `${form.team.size} picked`);
      strip.refresh();
      newView.update(ctx.getState());
    }
    const strip = createSquadStrip({ ctx, picked: form.team, pool: avail, onChange: refreshTeam });
    getPlan = () => strip.plan();
    for (const p of avail) {
      const onProj = p.assignment.type === 'project';
      const tag = h('span.sqtag');
      const row = h('button.pick', {
        onclick: () => { if (form.team.has(p.id)) form.team.delete(p.id); else form.team.add(p.id); refreshTeam(); },
        title: onProj ? `Currently on ${assignmentText(s, p)}. Picking moves them.` : doingText(s, p),
      },
      h('span.check', null, icon('check')),
      portrait(p, 30),
      (() => {
        const b = STATS.reduce((m, y) => ((p.skills?.[y.id] ?? 0) > (p.skills?.[m.id] ?? 0) ? y : m), STATS[0]);
        return h('span.pn', null, h('span.pnl', null, h('b', { text: p.name }), h('span.faint', { text: ` Lv${p.level}` })),
          h(`span.pjob${onProj ? '.onproj' : ''}`, { text: doingText(s, p) }),
          h('span.bestskill.pb', { title: `Best skill: ${b.skill} (drives ${b.product})` }, icon(b.icon, { size: 12 }), ` ${b.skill}`));
      })(),
      h('span.pr', { style: { background: ROLES[p.role]?.color } }),
      h('span.pm', null, moodFace(faceOf(p), 16)),
      tag);
      toggleClass(row, 'on', form.team.has(p.id));
      rows.set(p.id, { row, tag });
      team.append(row);
    }
    setText(countEl, `${form.team.size} picked`);
    return { avail, countEl, strip, team };
  }

  // Angles carry ai: false for the pre-AI approaches; older data has no flag and always needs one.
  function modelNeeded() {
    const a = ANGLES.find((x) => x.id === form.angle);
    return a ? a.ai !== false : !ctx.getState().era;
  }

  // Checked live, so clearing the name or losing cash disables Start right away.
  // With engineering automation on, a new product builds with nobody picked.
  const autoBuilds = (s) => automatedProject(s, { kind: 'new' });

  function blocker(s) {
    if (!form.category) return 'Pick a category';
    if (!form.angle) return s.era ? 'Pick an approach' : 'Pick an AI angle';
    if (modelNeeded() && !(s.models[form.model]?.available && !s.models[form.model]?.deprecated)) return 'Pick a model vendor';
    if (!form.name.trim()) return 'Name it';
    if (form.name.trim().length > NAME_MAX) return `Names are up to ${NAME_MAX} characters`;
    if (s.cash < (B.sizes[form.size]?.cost ?? 0)) return 'Not enough cash';
    if ((!form.team || form.team.size === 0) && !autoBuilds(s)) return 'Pick at least one person, or turn on engineering automation';
    return null;
  }

  function start() {
    const why = blocker(ctx.getState());
    if (why) { ctx.toast(why, 'warn'); return; }
    // Taken before the project exists: which squads post as squads and who is assigned by hand.
    const plan = getPlan?.() ?? { squads: [], people: [...form.team] };
    const res = ctx.act({ type: 'startProject', kind: 'new', name: form.name.trim(), category: form.category, angle: form.angle, model: modelNeeded() ? form.model : null, size: form.size });
    if (!res.ok) return;
    const s = ctx.getState();
    const proj = s.projects.find((j) => j.id === res.projectId);
    const done = proj ? commitPlan(ctx, plan, proj.id, form.team.size) : { placed: 0, wanted: form.team.size };
    if (done.placed < done.wanted) ctx.toast(`Only ${done.placed} of ${done.wanted} picked people could join ${proj?.name ?? 'the project'}.`, 'warn');
    ctx.sfx('confirm');
    form.name = suggestName(null, ctx.getState().era.id, ctx.getState().seed);
    form.team = null;
    form.angle = null;
    // The new screen's form is filled in again from nothing; the classic one keeps the kind of app picked.
    if (ctx.closeDrawer) Object.assign(form, { category: null, typed: false, namedFor: null });
    tab = 'projects';
    t.set(tab);
    render();
    // With the drawer out of the way time runs, the new work shows under the keys, and anything it raises
    // comes up over the office.
    ctx.closeDrawer?.();
  }

  function renderProjects(s, bind) {
    const out = [];
    if (!s.projects.length) out.push(h('div.empty', { text: 'Nothing in the works. Start a new product, or pick something below.' }));
    for (const j of s.projects) {
      const pct = h('span.num');
      const fill = h('i');
      const statEls = STAT_INFO.map((st) => {
        const v = h('b.num');
        const f = h('i', { style: { background: st.color } });
        return { st, v, f, el: h('div.pstat.named', { title: st.name }, h('span.skname', null, icon(st.icon, { size: 13 }), ` ${st.name}`), h('div.bar', null, f), v) };
      });
      const people = s.staff.filter((p) => p.assignment.type === 'project' && p.assignment.targetId === j.id);
      const addSel = picker({
        key: `add:${j.id}`, className: 'addsel', placeholder: '+ Add person', keepValue: false, title: 'Put someone on this project',
        options: s.staff.filter((p) => isAvailable(p) && !(p.assignment.type === 'project' && p.assignment.targetId === j.id))
          .map((p) => {
            const best = STATS.reduce((a, x) => ((p.skills?.[x.id] ?? 0) > (p.skills?.[a.id] ?? 0) ? x : a), STATS[0]);
            const idle = p.assignment.type === 'idle';
            return personOption(p, { sub: idle ? `Best at ${best.skill}` : assignmentText(s, p), stat: `${best.skill.slice(0, 5)} ${Math.round(p.skills?.[best.id] ?? 0)}` });
          }),
        onChange: (id) => ctx.act({ type: 'assign', staffId: id, assignment: { type: 'project', targetId: j.id } }),
      }).el;
      const crew = h('div.crew', null, ...people.map((p) => h('span.crewmate', { title: `${p.name}: click to take off this project` },
        portrait(p, 26), h('span', { text: p.name.split(' ')[0] }),
        h('button.x', { onclick: () => ctx.act({ type: 'assign', staffId: p.id, assignment: { type: ROLES[p.role]?.defaultAssignment ?? 'idle', targetId: null } }) }, icon('close', { size: 12 })))),
      people.length ? null : automatedProject(s, j) ? h('span.small.muted', { text: agentsHere(s) ? 'Agents are building this.' : 'Automation is building this.' }) : h('span.bad-t.small', { text: 'Nobody is working on this!' }), addSel,
      (s.squads ?? []).length ? h('button.btn.small.blue.addpeople-btn', { title: 'Pick people, or a whole squad', onclick: () => { ctx.sfx('click'); openAddPeople(ctx, j.id); } }, icon('team', { size: 14 }), ' Add people') : null,
      staffUpPool(s).length > 1 ? h('button.btn.small.blue.staffup-btn', { title: 'Move several people from maintenance or idle', onclick: () => { ctx.sfx('click'); openStaffUp(ctx, j.id); } }, icon('menu.staff', { size: 14 }), ' Staff up') : null);
      // A squad posted here gets a chip: its name and how many of it are on the project. Tap opens it.
      const squadChips = (s.squads ?? []).filter((q) => q.posting.type === 'project' && q.posting.targetId === j.id).map((q) => {
        const on = q.memberIds.filter((id) => people.some((p) => p.id === id)).length;
        return h('button.pill.squadpill.projsq', { type: 'button', title: 'Open this squad', onclick: () => ctx.open('staff', { tab: 'squads', squadId: q.id }) },
          icon('team', { size: 12 }), ` ${q.name} · ${on} of ${q.memberIds.length}`);
      });
      const meta = j.kind === 'research' ? 'Internal tool' : j.kind === 'new' ? `${CATEGORY[j.category]?.name ?? j.category} × ${ANGLES.find((a) => a.id === j.angle)?.name ?? j.angle}${j.model ? ` · ${MODEL[j.model]?.name ?? j.model}` : ''}` : KIND_LABEL[j.kind];
      out.push(h('div.card.proj', { dataset: { project: j.id } },
        h('div.row', null, h('span.pill.ink', { text: KIND_LABEL[j.kind] ?? j.kind }), h('b.ptitle', { text: projectLabel(s, j) }), ...squadChips, h('span.faint.small', { text: meta }), h('span.spacer'), pct,
          // Cancelling loses the progress, so it takes a second tap to confirm.
          confirmButton('Cancel', 'Lose progress?', 'small.danger.pcancel', () => { if (ctx.act({ type: 'cancelProject', projectId: j.id }).ok) ctx.sfx('close'); })),
        testWork(j) ? h('div.small.testwork', { text: testWork(j) }) : null,
        h('div.bar.thick', null, fill),
        j.kind === 'new' || j.kind === 'update' ? h('div.pstats', null, ...statEls.map((x) => x.el)) : null,
        j.compatibility ? h('div.small.legacy-compat', { text: `${WEB2_COPY.legacy_compat.name}: +${Math.round((j.compatibility.factor - 1) * 100)}% work, included in the total. ${WEB2_COPY.web2_best_viewed.text}` }) : null,
        crew));
      bind((st) => {
        const cur = st.projects.find((x) => x.id === j.id);
        if (!cur) return;
        const f = cur.pointsNeeded > 0 ? cur.progress / cur.pointsNeeded : 0;
        setWidth(fill, f);
        setText(pct, testWait(st, cur) ?? `${Math.floor(Math.min(1, f) * 100)}%  ${fmtNum(cur.progress)}/${fmtNum(cur.pointsNeeded)}`);
        const mx = Math.max(1, ...STAT_INFO.map((x) => cur.stats?.[x.id] ?? 0));
        for (const x of statEls) { const v = cur.stats?.[x.st.id] ?? 0; setWidth(x.f, v / mx); setText(x.v, Math.round(v)); }
      });
    }

    // Other kinds of work
    if (y2kSeason(s)) out.push(h('div.card', { dataset: { projectKind: 'y2k_compliance' } },
      h('b', { text: 'Y2K compliance contracts' }),
      h('p.small', { text: `${Y2K_PROJECT.desc} ${B.y2k.contractPoints} work points; pays ${fmtMoney(B.y2k.contractFee)} on completion. ${Math.max(0, B.y2k.contractLimit - (s.flags.y2k?.contracts ?? 0))} contracts left. Assign people after starting.` }),
      h('button.btn.blue', { disabled: !y2kProjectOpen(s), onclick: () => startKind({ kind: 'y2k_compliance' }) }, 'Start compliance contract')));
    const live = s.products.filter((p) => !p.killed);
    const updSel = picker({
      // An advisor option naming a product picks it here.
      key: 'update-product', value: live.some((p) => p.id === arg?.productId) ? arg.productId : live[0]?.id ?? '', title: 'Which product to update',
      options: live.map((p) => ({ value: p.id, label: `${p.name} v${p.version}`, stat: `score ${p.score.toFixed(1)}`, icon: 'update' })),
    });
    const migr = live.filter((p) => p.migrationDueWeek !== null && p.migrationDueWeek !== undefined);
    // An advisor option naming a product lands on its migration row when one is due (the option is
    // then "Start the migration"), else on Update a product.
    const argMigrates = migr.some((p) => p.id === arg?.productId);
    const other = h('div.grid.others', null,
      h('div.card.other', { dataset: !argMigrates && live.some((p) => p.id === arg?.productId) ? { product: arg.productId } : {} },
        h('b', null, icon('update'), ' Update a product'),
        h('span.small.muted', { text: 'Makes it fresh again and gets new reviews.' }),
        live.length ? h('div.row', null, updSel.el, h('button.btn.small.blue', { onclick: () => startKind({ kind: 'update', productId: updSel.value }) }, 'Start')) : h('span.faint.small', { text: 'No live products yet.' })),
      // Migration is about a vendor's model version: with no live product built on one (the early eras), no card.
      !live.some((p) => p.model) && !migr.length ? null : h('div.card.other', null,
        h('b', null, icon('migrate'), ' Model migration'),
        h('span.small.muted', { text: 'Vendors retire old versions. Skip a migration and the product breaks more every week.' }),
        migr.length ? h('div.col', null, ...migr.map((p) => h('div.row', { dataset: p.id === arg?.productId ? { product: p.id } : {} },
          h('span.small', { text: `${p.name}: due ${p.migrationDueWeek <= s.week ? 'NOW' : `in ${p.migrationDueWeek - s.week}w`}`, class: p.migrationDueWeek <= s.week ? 'bad-t small' : 'warn-t small' }),
          h('button.btn.small.blue', { onclick: () => startKind({ kind: 'migration', productId: p.id }) }, 'Migrate'))))
          : h('span.faint.small', { text: 'Nothing due.' })),
      h('div.card.other', null,
        h('b', null, icon('refactor'), ' Refactor'),
        h('span.small.muted', { text: `Humans read and clean the code. Cleans up messy code (now ${Math.round(s.comprehensionDebt)}).` }),
        h('button.btn.small.blue', { onclick: () => startKind({ kind: 'refactor' }) }, 'Start refactor')),
      h('div.card.other', null,
        h('b', null, icon('craft'), ' Craft project'),
        h('span.small.muted', { text: 'A lovingly hand-made side project. Big meaning boost for whoever builds it.' }),
        h('button.btn.small.blue', { onclick: () => startKind({ kind: 'craft' }) }, 'Start craft project')));
    // On the new screen Marketing is a tab of this menu, and each live product opens it picked.
    // A failing product the player left is off "things need you", so it keeps a mark here.
    const isLeft = ctx.leftNeeds?.for(s);
    const failing = (p) => p.health < B.needsYou.health && !!isLeft?.(`weak:${p.id}`);
    const promote = !s.unlocks || s.unlocks.marketing != null;
    if (live.length && (promote || live.some(failing))) out.push(h('div.section.newonly', { style: { marginTop: '1em' } }, h('h3', null, 'Live products'),
      ...live.map((p) => h('div.row.liverow', { dataset: { live: p.id } }, h('b', { text: `${p.name} v${p.version}` }), h('span.small.muted', { text: `score ${p.score.toFixed(1)}` }),
        failing(p) ? h('span.small.bad-t.leftmark', { text: brokenTime(s, p).words }) : null, h('span.spacer'),
        promote ? h('button.btn.small.blue.promote', { type: 'button', onclick: () => ctx.open('marketing', { productId: p.id }) }, 'Promote') : null))));
    out.push(h('div.section', { style: { marginTop: '1em' } }, h('h3', null, 'Start other work'), other));
    return out;
  }

  function startKind(action) {
    const res = ctx.act({ type: 'startProject', ...action });
    if (res.ok) ctx.sfx('confirm');
  }

  render();
  return {
    el: host,
    tabs: t.el,
    update(s) {
      inventoryLink.hidden = inventoryHidden(s);
      t.setLabel('projects', `Projects (${s.projects.length})`);
      // The last product can be killed while the list is up, which leaves only the form.
      if (!viewFor().el.isConnected && host.isConnected) { render(); return; }
      firstTab();
      viewFor().update(s);
    },
  };
}

// A short guide on the first project: what each choice trades off. It shows until the first
// product ships or the player closes it.
const GUIDE_KEY = 'hitl.pickGuideDone';
function pickGuide(s) {
  let done = false;
  try { done = localStorage.getItem(GUIDE_KEY) === '1'; } catch { /* storage unavailable: show it */ }
  if (done || (s.products?.length ?? 0) > 0) return null;
  const el = h('div.card.pickguide', null,
    h('div.row', null, icon('idea', { size: 18 }), h('b', { text: ' How to pick your first product' }), h('span.spacer'),
      h('button.btn.small', { onclick: () => { try { localStorage.setItem(GUIDE_KEY, '1'); } catch { /* shows again next time */ } el.remove(); } }, 'Got it')),
    h('ul', null,
      h('li', null, h('b', { text: 'Category' }), ' sets the price and the crowd. Cheap ones like Notes have lots of customers at a few dollars; pricey ones like CRM have fewer customers who pay more and expect more.'),
      h('li', null, h('b', { text: 'Angle' }), ' is your pitch. Some fit a category far better than others. Ship a combo and it earns stars, so next time you know.'),
      h('li', null, h('b', { text: 'Size' }), ' is speed against reach. Small ships fast and cheap; bigger takes longer and draws more customers.'),
      h('li', null, h('b', { text: 'Team' }), ' decides the reviews. Building makes Features, Craft makes Polish, Rigor makes Reliability (how rarely it breaks), Ideas make New ideas. Reviewers punish a product missing any of the first three, so mix skills.')));
  return el;
}

// The current market trend on a tile: "Trending +35%" or "Cooling -25%", or nothing.
function trendBadge(mult) {
  if (mult === 1) return null;
  const up = mult > 1;
  return h(`span.trendtag.${up ? 'up' : 'down'}`, { title: `Market trend: ${trendPct(mult)} customer growth and reviews` },
    icon(up ? 'arrow.up' : 'arrow.down', { size: 10 }), ` ${up ? 'Trending' : 'Cooling'} ${trendPct(mult)}`);
}
