import { h, setText, setWidth, fmtMoney, toggleClass, setClass } from '../dom.js';
import { FUNCTIONS, FUNCTION_INFO, MODEL, MODELS, ROLES, B, POLICIES, POLICY, policyUnlocked, policyLockText, roleName } from '../content.js';
import { jobLabel } from './common.js';

// Policies that cannot be on together. Data can declare it with excludes: [ids]; the standup pair is known here too.
const EXCLUSIVE = [['daily_standups', 'async_standups']];
// Policies that cost a one-off amount each time something happens rather than a weekly one.
const PER_LAUNCH_COST = { verify_masters: () => B.preinternet.verifyCost };
function exclusiveWith(p) {
  const ids = new Set([].concat(p.excludes ?? []));
  for (const group of EXCLUSIVE) if (group.includes(p.id)) group.filter((x) => x !== p.id).forEach((x) => ids.add(x));
  return [...ids];
}
import { liveView } from '../widgets.js';
import { oversightRequired, oversightProvided, automationCap } from '../../sim/automation.js';
import { automationWeeklyCost, policyCost, checkingCost } from '../../sim/economy.js';
import { STAT } from '../stats.js';
import { icon } from '../icons.js';
import { switchEl } from '../switch.js';
import { picker } from '../picker.js';
import { agentsHere } from '../v2content.js';
import { looked, unlooked } from '../hud/unlockNote.js';
import { lockLine } from '../hud/model.js';
import { lockedRow } from '../locked.js';

const LEVELS = [0, 0.25, 0.5, 0.75, 1];
const before = new Map(); // staffId -> the assignment they had before Assign put them on oversight
// A new or loaded game has other people and projects under the same ids.
export const forgetOverseers = () => before.clear();

const hoursOfChecking = (h) => {
  const n = Math.round(h * 10) / 10;
  return `${n} hour${n === 1 ? '' : 's'} of checking`;
};
const DEBT = { engineering: B.debtFromEngAuto, qa: B.debtFromQaAuto, ops: B.debtFromOpsAuto };

// One function's share of oversightRequired: the sim's own sum with every other dial at zero.
export function fnOversight(s, fn) {
  const automation = Object.fromEntries(Object.entries(s.automation).map(([f, a]) => [f, f === fn ? a : { ...a, level: 0 }]));
  return oversightRequired({ ...s, automation });
}

// Oversight hours a person would provide on duty: the sim's own total with them on oversight,
// minus the total with them off it.
export function overseerHours(s, p) {
  const withAs = (type) => ({ ...s, staff: s.staff.map((x) => (x.id === p.id ? { ...x, assignment: { type, targetId: null } } : x)) });
  return Math.max(0, oversightProvided(withAs('oversight')) - oversightProvided(withAs('idle')));
}

// Everyone who can take oversight now: the people on duty first, then the most hours added.
export function overseerCandidates(s) {
  return s.staff.filter((p) => p.mood !== 'away')
    .map((p) => ({ p, on: p.assignment.type === 'oversight', hours: overseerHours(s, p) }))
    .sort((a, b) => (b.on - a.on) || (b.hours - a.hours));
}

export function fnCost(s, fn) {
  const a = s.automation[fn];
  if (!a) return 0;
  return automationWeeklyCost(s, fn);
}

const rigorOf = (p) => p.skills?.reliability ?? 0;

// What checking the agents adds to or takes off their bill, and why, or null when it changes nothing.
export function checkingLine(s) {
  const cost = Math.round(checkingCost(s));
  if (!cost) return null;
  if (cost < 0) return { text: `Good checking saves ${fmtMoney(-cost)} a week.`, good: true };
  const eyes = s.staff.filter((p) => p.mood !== 'away' && p.assignment.type === 'oversight');
  const adds = `${fmtMoney(cost)} a week`;
  if (!eyes.length) return { text: `Nobody is checking: that adds ${adds}.`, good: false };
  const short = oversightProvided(s) < oversightRequired(s);
  const weak = eyes.reduce((a, p) => a + rigorOf(p), 0) / eyes.length < B.checkingCost.evenRigor;
  const why = short && weak ? `Unchecked hours and low ${STAT.reliability.skill} add` : short ? 'Unchecked hours add' : `Low ${STAT.reliability.skill} on checking adds`;
  return { text: `${why} ${adds}.`, good: false };
}

function outputText(s, fn) {
  const a = s.automation[fn];
  const lvl = a.level;
  if (lvl <= 0) return 'Off: humans do this';
  const cap = (s.models[a.model]?.capability ?? MODEL[a.model]?.capability ?? 70) / 100;
  switch (fn) {
    case 'engineering': return `+${(B.autoEngPoints * lvl * cap * (s.policies.pair ? B.pairAutoMult : 1)).toFixed(1)} work pts/wk`;
    case 'support': return `+${Math.round(lvl * B.autoSupportHours)} support hrs/wk`;
    case 'sales': return `+${(lvl * B.autoSalesBoost * 100).toFixed(1)}% deal closing`;
    case 'marketing': return `+${Math.round(lvl * B.autoMarketingHype * 100)}% hype, -${Math.round(lvl * B.autoMarketingBrandPenalty * 100)}% brand gain`;
    case 'qa': return 'Tests itself. Mostly.';
    case 'ops': return 'Runs the servers. Mostly.';
    default: return '';
  }
}

function affected(s, fn) {
  return s.staff.filter((p) => (ROLES[p.role]?.automatedBy?.[fn] ?? 0) > 0);
}

// Automation and Policies are separate menus sharing this module: each shows only its own view.
export function automationPanel(ctx) { return panelOf(ctx, 'dials'); }
export function policiesPanel(ctx, arg) { return panelOf(ctx, 'policies', arg); }

function panelOf(ctx, tab, arg) {
  const host = h('div');
  // The standups carry a New mark the first time the policies are looked at.
  const newStandups = tab === 'policies' && unlooked(ctx.getState(), 'standups');
  if (newStandups) ctx.act(looked('standups'));

  const dials = liveView(
    (s) => [FUNCTIONS.map((f) => `${s.automation[f]?.level}${s.automation[f]?.model}`).join(), s.policies.pair ? 1 : 0, s.era?.id,
      MODELS.map((m) => `${s.models[m.id]?.available}${s.models[m.id]?.deprecated}`).join()].join('|'),
    (s, bind) => {
      // Oversight summary
      const whatEl = h('span');
      const reqEl = h('b.num');
      const provEl = h('b.num');
      const ovFill = h('i');
      const ovNote = h('span.small');
      const costEl = h('b.num');
      const debtEl = h('b.num');
      const checkNote = h('div.small.checkcost');
      bind((st) => {
        const line = checkingLine(st);
        checkNote.hidden = !line;
        setText(checkNote, line?.text ?? '');
        setClass(checkNote, `small checkcost ${line?.good ? 'good-t' : 'bad-t'}`);
        const req = oversightRequired(st);
        const prov = oversightProvided(st);
        setText(whatEl, agentsHere(st) ? 'Checking the agents:' : 'Checking the work:');
        setText(reqEl, `${Math.round(req)}`);
        setText(provEl, `${Math.round(Math.min(prov, req))}`);
        const short = req > 0 && prov < req;
        setWidth(ovFill, req > 0 ? prov / req : 1);
        ovFill.style.background = short ? '#e5484d' : '#34c38f';
        setClass(provEl, short ? 'num bad-t' : 'num good-t');
        const overseers = st.staff.filter((p) => p.assignment.type === 'oversight').length;
        const what = agentsHere(st) ? 'agents' : 'automation';
        const checking = `${overseers} ${overseers === 1 ? 'person' : 'people'} checking`;
        const hours = (n) => `${n} hour${n === 1 ? '' : 's'}`;
        const spare = Math.round(prov - req);
        setText(ovNote, req <= 0 ? `No ${what} running, nothing to check.`
          : short ? `${hours(Math.round(req - prov))} short. ${agentsHere(st) ? 'Unwatched agents go rogue more often, and nobody catches them.' : 'Unchecked automation slips up more often, and nobody catches it.'} ${checking}.`
            : `Covered${spare > 0 ? `, ${hours(spare)} to spare` : ''}. ${checking}, ready to catch mistakes.`);
        setClass(ovNote, short ? 'small bad-t' : 'small muted');
        setText(costEl, `${fmtMoney(FUNCTIONS.reduce((a, f) => a + fnCost(st, f), 0))}/wk`);
        const debt = FUNCTIONS.reduce((a, f) => a + (DEBT[f] ?? 0) * (st.automation[f]?.level ?? 0), 0);
        setText(debtEl, debt > 0 ? `+${debt.toFixed(1)} a week` : 'none');
      });
      // Assign overseers right here: who can take it, what they do now, and the hours they'd add.
      const pickList = h('div.ovpick');
      pickList.style.display = 'none';
      const pickBtn = h('button.btn.small', { 'aria-expanded': 'false', onclick: () => {
        const open = pickList.style.display === 'none';
        pickList.style.display = open ? '' : 'none';
        pickBtn.setAttribute('aria-expanded', String(open));
        setText(pickBtn, open ? 'Done' : 'Pick people to check');
      } }, 'Pick people to check');
      let pickSig = '';
      // Relieve sends someone back to what they did before this list put them on oversight, if the sim
      // still takes it (the project may have shipped); else to their role's usual work. The memory is
      // this session's; after a reload it's the usual work.
      function relieve(p) {
        const prev = before.get(p.id);
        const tries = [prev, { type: ROLES[p.role]?.defaultAssignment ?? 'idle', targetId: null }].filter((a) => a && a.type !== 'oversight');
        for (const [i, a] of tries.entries()) {
          const res = ctx.act({ type: 'assign', staffId: p.id, assignment: a }, { quiet: i < tries.length - 1 });
          if (res?.ok) { before.delete(p.id); ctx.sfx('click'); return; }
        }
      }
      bind((st) => {
        const sig = st.staff.map((p) => `${p.id}${p.mood}${p.assignment.type}${p.assignment.targetId ?? ''}${Math.round(rigorOf(p))}`).join();
        if (sig === pickSig) return;
        pickSig = sig;
        const rows = overseerCandidates(st);
        pickList.replaceChildren(...(rows.length ? rows.map(({ p, on, hours }) => h(`div.ovrow${on ? '.on' : ''}`, null,
          h('b.ovname', { text: p.name }),
          h('span.small.muted', { text: `${roleName(p.role)} · ${on ? jobLabel(st, 'oversight').toLowerCase() : jobLabel(st, p.assignment.type)}` }),
          h('span.spacer'),
          h('span.num.small.ovrigor', { text: `${STAT.reliability.skill} ${Math.round(rigorOf(p))}` }),
          h('span.num.small.ovhrs', { text: `${on ? '' : '+'}${hours.toFixed(0)}h` }),
          on ? h('button.btn.small', { onclick: () => relieve(p) }, 'Relieve')
            : h('button.btn.small.go', { onclick: () => {
              const prev = { type: p.assignment.type, targetId: p.assignment.targetId ?? null };
              if (ctx.act({ type: 'assign', staffId: p.id, assignment: { type: 'oversight', targetId: null } }).ok) { before.set(p.id, prev); ctx.sfx('confirm'); }
            } }, 'Assign')))
          : [h('div.small.muted', { text: 'Nobody is free to check right now.' })]));
      });
      const summary = h('div.card.autosum', null,
        h('div.ovhead', null, h('b', null, icon('oversight'), ' ', whatEl), h('span', null, provEl, ' of ', reqEl, ' hours covered'), h('span.spacer'),
          pickBtn),
        h('div.bar.thick', null, ovFill),
        ovNote,
        pickList,
        h('div.row.wrap.autometa', null,
          h('span.pill', null, icon('money'), ' Automation cost ', costEl),
          h('span.pill.warn', null, icon('debt'), ' Messy code ', debtEl),
          s.policies.pair ? h('span.pill.good', null, icon('pair'), ' AI as Pair: less output, far less meaning drain') : null),
        checkNote);

      const rows = h('div.autorows');
      for (const fn of FUNCTIONS) {
        const a = s.automation[fn] ?? { level: 0, model: 'chatgbt' };
        // The era caps each function; levels above the cap stay visible but locked.
        const cap = automationCap(s, fn);
        const capWhy = cap <= 0 ? (s.era?.id === 'chatgbt' ? 'Arrives with Agents' : 'Arrives with the ChatGBT moment') : `Capped at ${Math.round(cap * 100)}% until Agents`;
        const seg = h('div.seg', null, ...LEVELS.map((lv) => {
          const over = lv > cap + 1e-6;
          const b = h('button.segb', { disabled: over, title: over ? capWhy : '', onclick: () => { if (ctx.act({ type: 'setAutomation', fn, level: lv, model: a.model }).ok) ctx.sfx('click'); } }, `${lv * 100}%`);
          toggleClass(b, 'on', Math.abs(a.level - lv) < 0.01);
          toggleClass(b, 'hot', lv >= 0.75);
          return b;
        }));
        const modelSel = picker({
          key: `model:${fn}`, value: a.model, title: 'Which model runs it',
          options: MODELS.filter((m) => (s.models[m.id]?.available && !s.models[m.id]?.deprecated) || m.id === a.model)
            .map((m) => ({ value: m.id, label: m.name, stat: `${Math.round(m.guardrails * 100)}% guard`, icon: 'agentic' })),
          onChange: (m) => ctx.act({ type: 'setAutomation', fn, level: a.level, model: m }),
        }).el;

        const who = affected(s, fn);
        const meanEl = h('span.num');
        const whoEl = h('span.small');
        bind((st) => {
          const ppl = affected(st, fn);
          const avg = ppl.length ? ppl.reduce((x, p) => x + p.meaning, 0) / ppl.length : 0;
          setText(meanEl, ppl.length ? Math.round(avg) : '-');
          setClass(meanEl, `num ${avg < 35 && ppl.length ? 'bad-t' : avg < 55 && ppl.length ? 'warn-t' : ''}`);
          setText(whoEl, ppl.length ? `${ppl.length} affected, meaning ` : 'Nobody affected');
        });
        const priceEl = h('span.ro');
        // The price follows who is checking, which changes without the rows being drawn again.
        bind((st) => setText(priceEl, st.automation[fn]?.level > 0 ? `${fmtMoney(fnCost(st, fn))}/wk` : ''));
        const ov = fnOversight(s, fn);
        const debt = (DEBT[fn] ?? 0) * a.level;
        rows.append(h('div.autorow', { class: `${a.level > 0 ? 'lit' : ''}${cap <= 0 ? ' capped' : ''}` },
          h('div.fname', null, h('span.fico', null, icon(`fn.${fn}`)), h('b', { text: FUNCTION_INFO[fn].name })),
          seg,
          modelSel,
          h('div.readouts', null,
            cap < 1 ? h('span.ro.warn-t', null, icon('lock', { size: 12 }), ` ${capWhy}`) : null,
            cap > 0 ? h('span.ro.good-t', { text: outputText(s, fn) }) : null,
            priceEl,
            ov > 0 ? h('span.ro.warn-t', null, icon('oversight', { size: 12 }), ` ${hoursOfChecking(ov)}`) : null,
            debt > 0 ? h('span.ro.bad-t', null, icon('debt', { size: 12 }), debt < 0.05 ? ' a little messy code' : ` +${debt.toFixed(1)} messy code a week`) : null),
          h('div.whoaff', { title: who.map((p) => p.name).join(', ') }, whoEl, meanEl)));
      }
      return [summary, rows,
        h('div.small.muted.autonote', { text: 'Automation is cheap output. It also drains the meaning of the people whose work it replaces, piles up code nobody understands, and needs humans watching it.' })];
    });

  const pol = liveView(
    (s) => [Object.keys(s.policies).sort().join(), s.staff.length, lockLine(s, 'standups'),Math.floor(s.week / 13), POLICIES.map((p) => policyUnlocked(s, p) ? 1 : 0).join('')].join('|'),
    // With progressive unlocks, a policy appears only once it has arrived.
    // Standups, while locked, are one gray card after everything that can be used.
    (s) => h('div.policies', null, ...[...POLICIES.filter((p) => !s.unlocks || s.policies[p.id] || policyUnlocked(s, p)).map((p) => {
      const on = !!s.policies[p.id];
      const rivals = exclusiveWith(p).filter((id) => POLICY[id]);
      const rivalOn = rivals.find((id) => s.policies[id]);
      const unlocked = policyUnlocked(s, p);
      const sw = switchEl({
        label: p.name,
        on,
        disabled: !on && !unlocked,
        title: !on && !unlocked ? policyLockText(p) : undefined,
        onclick: () => { if (ctx.act({ type: 'setPolicy', id: p.id, on: !on }).ok) ctx.sfx(on ? 'close' : 'confirm'); },
      });
      const card = h('div.card.policy', { dataset: { policy: p.id } },
        h('div.row', null, h('b.pname', { text: p.name }), newStandups && p.with === 'standups' ? h('span.pill.good', { text: 'New' }) : null, h('span.spacer'), sw),
        h('div.small', { text: p.desc }),
        h('div.row.wrap', null,
          (() => { const c = policyCost(s, p.id); const grows = c !== (p.weeklyCost ?? 0); const perLaunch = PER_LAUNCH_COST[p.id]?.(); if (perLaunch) return h('span.pill', { title: `${fmtMoney(perLaunch)} for each boxed launch; no weekly cost` }, icon('money'), ` ${fmtMoney(perLaunch)}/launch`); return h('span.pill', { title: !c ? 'No weekly cost' : grows ? `${fmtMoney(c)} a week now. Grows with the company.` : `${fmtMoney(c)} a week` }, icon('money'), c ? ` ${fmtMoney(c)}/wk` : ' Free'); })(),
          !unlocked && !on ? h('span.pill.warn', null, icon('lock', { size: 12 }), ` ${policyLockText(p)}`) : on ? h('span.pill.good', null, icon('check'), ' Active') : null,
          rivals.length ? h('span', { class: rivalOn && !on ? 'pill warn' : 'pill', title: 'Only one of these can be on at a time' },
            icon('migrate', { size: 12 }), rivalOn && !on ? ` Turns off ${POLICY[rivalOn].name}` : ` Either this or ${rivals.map((id) => POLICY[id].name).join(', ')}`) : null));
      toggleClass(card, 'on', on);
      toggleClass(card, 'locked', !unlocked && !on);
      return card;
    }), lockLine(s, 'standups') ? h('div.card.policy.lockcard', { dataset: { locked: 'standups' } }, lockedRow(lockLine(s, 'standups'), 'Standups')) : null].filter(Boolean)));

  const view = tab === 'dials' ? dials : pol;
  host.replaceChildren(view.el);
  view.update(ctx.getState(), true);
  // A link to one policy brings it into view once the panel is up.
  if (arg?.policy) queueMicrotask(() => host.querySelector(`[data-policy="${arg.policy}"]`)?.scrollIntoView?.({ block: 'nearest' }));
  return {
    el: host,
    update(s) { view.update(s); },
  };
}
