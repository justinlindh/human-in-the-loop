import { h, setText, setWidth, setHidden, fmtMoney, toggleClass } from '../dom.js';
import { CHANNELS, CHANNEL, B, OFFICE_STAGES } from '../content.js';
import { periodChannel } from '../../data/early-eras.js';
import { ERA } from '../v2content.js';
import { campaignCost, hypeJab } from '../../sim/marketing.js';
import { eraAtLeast } from '../../sim/eras.js';
import { liveView, meter } from '../widgets.js';
import { icon } from '../icons.js';
import { audienceOn, audienceArt, bigCampaigns, brandHeld, AUDIENCE_WORDS } from '../audience.js';
import { worthLine, worthOf, worthText } from '../jobWorth.js';

// A campaign target is a live product or a pre-launch 'new' project (hype banks until launch).
function targets(s) {
  return [
    ...s.products.filter((p) => !p.killed).map((p) => ({ key: `p:${p.id}`, kind: 'product', id: p.id, name: p.name, sub: `v${p.version} · score ${p.score.toFixed(1)}` })),
    ...s.projects.filter((j) => j.kind === 'new').map((j) => ({ key: `j:${j.id}`, kind: 'project', id: j.id, name: j.name, sub: 'Pre-launch' })),
  ];
}

// A boxed product has buyers, not signups; with nothing picked, a pre-internet company reads as boxed.
export function boxedTarget(s, t) {
  if (!t) return s.era?.id === 'preinternet';
  if (t.kind === 'product') return !!s.products.find((p) => p.id === t.id)?.boxed;
  return s.projects.find((j) => j.id === t.id)?.angle === 'boxed';
}

function hypeOf(s, t) {
  if (!t) return 0;
  if (t.kind === 'product') return s.products.find((p) => p.id === t.id)?.hype ?? 0;
  return s.projects.find((j) => j.id === t.id)?.bankedHype ?? 0;
}

export function wrapperRisk(p) {
  const gap = B.wrapperGap ?? 2.5;
  const over = p.hype / 10 - p.score;
  if (over > gap) return 'hit';
  if (over > gap - 1.5) return 'near';
  return null;
}

const RUNNING_OPEN = 3;

// With a campaign running itself at every launch, what is left here is the brand, what is running and for
// whom, and the big campaigns once they arrive.
function shortPanel(ctx, arg) {
  let sel = arg?.productId ?? null;
  let all = false;
  const live = (s) => s.products.filter((p) => !p.killed);

  const view = liveView(
    (s) => [live(s).map((p) => `${p.id}${p.name}`).join(), sel, s.officeStage, s.era?.id, s.campaigns.map((c) => c.id).join(),
      s.staff.filter((p) => p.assignment.type === 'marketing').length, s.automation.marketing?.level, all].join('|'),
    (s, bind) => {
      const list = live(s);
      if (!list.some((p) => p.id === sel)) sel = list[0]?.id ?? null;
      const big = bigCampaigns(s);

      const brand = meter({ label: 'Brand', cls: 'brand thick' });
      const riskIco = h('span');
      const riskText = h('span');
      const risk = h('div.riskline', null, riskIco, ' ', riskText);
      let riskKind = null;
      bind((st) => {
        brand.set(st.brand);
        // The product furthest past what it delivers, since any of them can be hyped by a post.
        const worst = live(st).map((p) => ({ p, r: wrapperRisk(p) })).filter((x) => x.r).sort((a, b) => (b.r === 'hit') - (a.r === 'hit'))[0];
        const r = worst?.r ?? null;
        toggleClass(risk, 'show', !!r);
        toggleClass(risk, 'hit', r === 'hit');
        if (r && r !== riskKind) riskIco.replaceChildren(icon(r === 'hit' ? 'wrapper' : 'warn'));
        riskKind = r;
        if (worst) setText(riskText, r === 'hit'
          ? `Hype (${Math.round(worst.p.hype)}) is way past what ${worst.p.name} delivers (score ${worst.p.score.toFixed(1)}). Expect "${hypeJab(worst.p)}" jokes and customers leaving.`
          : `Hype is getting ahead of ${worst.p.name}'s quality. Improve it with an update before pushing harder.`);
      });

      // One line for each product, however many campaigns it has, newest first.
      const groups = new Map();
      for (const cp of [...s.campaigns].reverse()) {
        const key = cp.productId ?? cp.projectId;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(cp);
      }
      const rows = [...groups.values()];
      const running = (all ? rows : rows.slice(0, RUNNING_OPEN)).map((group) => {
        const cp = group[0];
        const own = !cp.channel;
        const tname = cp.productId ? s.products.find((p) => p.id === cp.productId)?.name : s.projects.find((j) => j.id === cp.projectId)?.name;
        const what = own ? `${cp.name ? `${cp.name} ` : ''}for ${AUDIENCE_WORDS[cp.audience]?.name ?? '?'}` : CHANNEL[cp.channel]?.name ?? cp.channel;
        const more = group.length > 1 ? `, and ${group.length - 1} more` : '';
        const fill = h('i', { style: { background: '#ffb020' } });
        const left = h('span.fitleft.num');
        const held = h('div.small.bad-t.fitheld', { hidden: true });
        const ids = new Set(group.map((x) => x.id));
        const total = (x) => (x.channel ? CHANNEL[x.channel]?.weeks ?? x.weeksLeft : Math.max(B.audience.hypeWeeks, B.audience.brandWeeks));
        bind((st) => {
          const product = st.products.find((p) => p.id === cp.productId);
          const why = product ? brandHeld(st, product) : '';
          setText(held, why);
          setHidden(held, !why);
          // The line counts down the campaign with the longest to run.
          let last = null;
          for (const x of st.campaigns) if (ids.has(x.id) && (!last || x.weeksLeft > last.weeksLeft)) last = x;
          if (!last) return;
          setWidth(fill, last.weeksLeft / Math.max(1, total(last)));
          setText(left, `${last.weeksLeft} ${last.weeksLeft === 1 ? 'week' : 'weeks'} left`);
        });
        return h('div.fitcard.fitrunning', { dataset: { campaign: cp.id } },
          h('div.fitline', null, own ? audienceArt(cp.audience, 24) : icon(`channel.${cp.channel}`),
            h('span.fitwhat', null, h('b', { text: tname ?? '?' }), ` \u00b7 ${what}${more}`), left),
          h('div.bar', null, fill), held);
      });
      if (rows.length > RUNNING_OPEN) {
        running.push(h('button.btn.small.fitall', { onclick: () => { all = !all; view.update(ctx.getState(), true); } },
          all ? 'Show fewer' : `Show ${rows.length - RUNNING_OPEN} more`));
      }

      const cards = big.map((c) => {
        const smallOffice = s.officeStage < (c.minStage ?? 0);
        const price = h('b.num');
        const why = h('span.why.small');
        const btn = h('button.btn.small.primary', {
          onclick: () => { if (sel && ctx.act({ type: 'runCampaign', channel: c.id, productId: sel, projectId: null }).ok) ctx.sfx('coin'); },
        }, 'Run');
        bind((st) => {
          const cost = campaignCost(st, c.id);
          setText(price, fmtMoney(cost));
          const r = smallOffice ? `Needs ${OFFICE_STAGES[c.minStage]?.name ?? 'a bigger office'}` : !sel ? 'Nothing to promote' : st.cash < cost ? 'Not enough cash' : '';
          btn.disabled = !!r;
          setText(why, r);
        });
        return h('div.card.chan', { dataset: { channel: c.id } },
          h('div.row', null, h('span.cico', null, icon(`channel.${c.id}`)), h('b', { text: c.name }), h('span.spacer'), price),
          h('div.small.muted', { text: `${c.weeks} ${c.weeks === 1 ? 'week' : 'weeks'} \u00b7 hype ${c.hype}/wk \u00b7 brand +${c.brand}/wk` }),
          h('div.row', null, why, h('span.spacer'), btn));
      });

      const marketers = s.staff.filter((p) => p.assignment.type === 'marketing').length;
      const auto = s.automation.marketing?.level ?? 0;
      return [
        h('div.section', null, h('div.card.mkstats', null,
          h('div.mkmeters', null, brand.el),
          risk,
          h('div.row.wrap.small', null,
            h('span', { class: marketers ? 'pill good' : 'pill warn' }, icon('marketer'), ` ${marketers} marketer${marketers === 1 ? '' : 's'} boosting campaigns`),
            auto > 0 ? h('span.pill.warn', null, icon('agentic'), ` AI copy at ${Math.round(auto * 100)}%: more hype, less brand`) : h('span.pill', null, icon('humanCopy'), ' Human-written copy')))),
        h('div.section', null, h('h3', null, 'Running now', h('span.aside', { text: 'every launch starts its own' })),
          running.length ? h('div.col', null, ...running) : h('div.empty', { text: 'Nothing running. The next launch starts one.' })),
        big.length
          // The campaigns come first, so a long product list doesn't push them out of sight.
          ? h('div.section', null, h('h3', null, 'Big campaigns', h('span.aside', { text: sel ? `for ${list.find((p) => p.id === sel)?.name}` : 'for one product' })),
            h('div.col', null, ...cards),
            list.length > 1 ? h('div.tiles.targets', null, ...list.map((p) => {
              const b = h('button.tile', { dataset: { product: p.id }, onclick: () => { sel = p.id; view.update(ctx.getState(), true); } },
                h('span.tn', { text: p.name }), h('span.ts', { text: `v${p.version} \u00b7 score ${p.score.toFixed(1)}` }));
              toggleClass(b, 'on', p.id === sel);
              return b;
            })) : null)
          : null,
      ].filter(Boolean);
    });

  return { el: view.el, update: (s, f) => view.update(s, f) };
}

export function marketingPanel(ctx, arg) {
  if (audienceOn()) return shortPanel(ctx, arg);
  // A productId (an advisor option) opens with that product picked as the campaign target.
  let sel = arg?.productId ? `p:${arg.productId}` : null;

  const view = liveView(
    (s) => [targets(s).map((t) => t.key).join(), sel, s.officeStage, s.era?.id, s.campaigns.map((c) => c.id).join(),
      s.staff.filter((p) => p.assignment.type === 'marketing').length, s.automation.marketing?.level, worthText(worthOf(s, 'marketing'))].join('|'),
    (s, bind) => {
      const list = targets(s);
      if (!list.some((t) => t.key === sel)) sel = list[0]?.key ?? null;
      const target = list.find((t) => t.key === sel);

      // Company brand plus the selected target's hype
      const brand = meter({ label: 'Brand', cls: 'brand thick' });
      const hype = meter({ label: 'Hype', cls: 'thick', color: '#ffb020' });
      const riskText = h('span');
      const riskIco = h('span');
      const risk = h('div.riskline', null, riskIco, ' ', riskText);
      let riskKind = null;
      bind((st) => {
        brand.set(st.brand);
        hype.set(hypeOf(st, target));
        const p = target?.kind === 'product' ? st.products.find((x) => x.id === target.id) : null;
        const r = p ? wrapperRisk(p) : null;
        toggleClass(risk, 'show', !!r);
        toggleClass(risk, 'hit', r === 'hit');
        if (r && r !== riskKind) riskIco.replaceChildren(icon(r === 'hit' ? 'wrapper' : 'warn'));
        riskKind = r;
        if (p && r) setText(riskText, r === 'hit'
          ? `Hype (${Math.round(p.hype)}) is way past what ${p.name} delivers (score ${p.score.toFixed(1)}). Expect "${hypeJab(p)}" jokes and customers leaving.`
          : `Hype is getting ahead of ${p.name}'s quality. Improve it with an update before pushing harder.`);
      });

      const tgtRow = h('div.tiles.targets', null, ...list.map((t) => {
        const b = h('button.tile', { dataset: t.kind === 'product' ? { product: t.id } : {}, onclick: () => { sel = t.key; view.update(ctx.getState(), true); } },
          h('span.tn', { text: t.name }), h('span.ts', { text: t.sub }));
        toggleClass(b, 'on', t.key === sel);
        return b;
      }));

      const marketers = s.staff.filter((p) => p.assignment.type === 'marketing').length;
      const auto = s.automation.marketing?.level ?? 0;
      const stats = h('div.card.mkstats', null,
        h('div.mkmeters', null, brand.el, hype.el),
        risk,
        h('div.row.wrap.small', null,
          worthLine(worthOf(s, 'marketing'))
            ?? h('span', { class: marketers ? 'pill good' : 'pill warn' }, icon('marketer'), ` ${marketers} marketer${marketers === 1 ? '' : 's'} boosting campaigns`),
          auto > 0 ? h('span.pill.warn', null, icon('agentic'), ` AI copy at ${Math.round(auto * 100)}%: more hype, less brand`) : h('span.pill', null, icon('humanCopy'), ' Human-written copy')));

      // Channel cards
      const chans = h('div.tiles.chans');
      for (const c of CHANNELS.map((channel) => periodChannel(s.era.id, channel)).filter(Boolean)) {
        const smallOffice = s.officeStage < (c.minStage ?? 0);
        const later = !!c.era && !eraAtLeast(s, c.era);
        const locked = smallOffice || later;
        const price = h('b.num');
        const btn = h('button.btn.small.primary', {
          onclick: () => {
            if (!target) return;
            const res = ctx.act({ type: 'runCampaign', channel: c.id, productId: target.kind === 'product' ? target.id : null, projectId: target.kind === 'project' ? target.id : null });
            if (res.ok) ctx.sfx('coin');
          },
        }, 'Run');
        const why = h('span.why.small');
        bind((st) => {
          // What the sim will charge: a fame campaign's price grows with revenue.
          const cost = campaignCost(st, c.id);
          setText(price, fmtMoney(cost));
          const r = smallOffice ? `Needs ${OFFICE_STAGES[c.minStage]?.name ?? 'a bigger office'}`
            : later ? `Arrives with the ${ERA[c.era]?.name ?? c.era} era` : !target ? 'Nothing to promote' : st.cash < cost ? 'Not enough cash' : '';
          btn.disabled = !!r;
          setText(why, r);
        });
        const card = h('div.card.chan', null,
          h('div.row', null, h('span.cico', null, icon(locked ? 'lock' : `channel.${c.id}`)), h('b', { text: c.name }), h('span.spacer'), price),
          h('div.small.muted', { text: c.desc }),
          h('div.row.wrap.chanstats', null,
            h('span.pill', null, icon('clock'), ` ${c.weeks}w`),
            h('span.pill', { style: { background: '#ffecc2' } }, icon('hype'), ` ${c.hype}/wk hype`),
            c.brand > 0 ? h('span.pill', { style: { background: '#ece3ff' } }, icon('brand'), ` +${c.brand}/wk brand`) : h('span.pill.faint', { text: 'no brand' })),
          h('div.row', null, why, h('span.spacer'), btn));
        toggleClass(card, 'locked', locked);
        chans.append(card);
      }

      // Active campaigns
      const active = h('div.grid.camps');
      for (const cp of s.campaigns) {
        const ch = CHANNEL[cp.channel];
        const tname = cp.productId ? s.products.find((p) => p.id === cp.productId)?.name : s.projects.find((j) => j.id === cp.projectId)?.name;
        const fill = h('i', { style: { background: '#ffb020' } });
        const left = h('span.num.small');
        bind((st) => {
          const c2 = st.campaigns.find((x) => x.id === cp.id);
          if (!c2) return;
          setWidth(fill, c2.weeksLeft / Math.max(1, ch?.weeks ?? c2.weeksLeft));
          setText(left, `${c2.weeksLeft}w left`);
        });
        active.append(h('div.camp', null, icon(`channel.${cp.channel}`), h('b', { text: ch?.name ?? cp.channel }),
          h('span.muted.small', { text: `for ${tname ?? '?'}` }), h('div.bar', null, fill), left));
      }

      return [
        list.length
          ? h('div.section', null, h('h3', null, 'Promote', h('span.aside', { text: 'pre-launch hype carries over at launch' })), tgtRow)
          : h('div.empty', { text: 'Nothing to promote yet. Start a product in Build: you can hype it before launch.' }),
        h('div.section', null, stats),
        h('div.section', null, h('h3', null, 'Channels', h('span.aside', { text: `hype brings ${boxedTarget(s, target) ? 'buyers' : 'signups'} now, brand keeps customers forever` })), chans),
        h('div.section', null, h('h3', null, `Running campaigns (${s.campaigns.length})`),
          s.campaigns.length ? active : h('div.empty', { text: 'No campaigns running.' })),
      ];
    });

  return { el: view.el, update: (s, f) => view.update(s, f) };
}
