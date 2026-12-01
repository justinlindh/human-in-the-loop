import { describe, it, expect } from 'vitest';
import { createGame } from '../../src/sim/state.js';
import { eraOnlyAllowsText, eraAllowsText, eraLines } from '../../src/sim/eras.js';
import { REPLY_ALL } from '../../src/data/mail.js';
import { openCyberKinds } from '../../src/sim/incidents.js';
import { categoryOutlook } from '../../src/sim/market.js';
import { CATEGORIES } from '../../src/data/categories.js';
import { INCIDENT_EVENT } from '../../src/data/events.js';
import { addProduct } from './helpers.js';

const start = (startEra, seed = 3) => createGame({ seed, startEra });

const PRE_WEB = [
  'Monitoring the situation. Traffic dipped 2% at lunch. Could be nothing. Could be everything.',
  'Watching every metric in real time. None of them are signups, but I am watching.',
  'I have six dashboards open. One of them is the weather. Monitoring the situation.',
  'Sent from my phone. Please remove me.',
  'Building an app to track my houseplants. It has a database and no users.',
  'Our webinar had forty signups and nine attendees. Nine is a lot.',
  'Updated the website screenshots. They were two versions old.',
  'Chasing a big account. They want SSO, a discount, and a hug.',
  'Ran a phishing test. Four people clicked. Fun meeting later.',
  'We launched Planio and nothing is on fire. I keep refreshing the dashboard anyway.',
];

describe('issue #2065: modern lines stay out of early eras', () => {
  it('a pre-internet company never hears about web traffic, signups, dashboards, websites, apps, SSO or phishing', () => {
    const s = start('preinternet');
    for (const l of PRE_WEB) expect(eraOnlyAllowsText(s, l), l).toBe(false);
    expect(eraOnlyAllowsText(s, 'Off for two weeks. If the phone rings, I am not here.')).toBe(true);
  });

  it('a reply-all storm in 1990 has no phone replies, and keeps them later', () => {
    const phone = 'Sent from my phone. Please remove me.';
    expect(eraLines(start('preinternet'), REPLY_ALL.replies)).not.toContain(phone);
    expect(eraLines(start('classic'), REPLY_ALL.replies)).toContain(phone);
  });

  it('the same lines still fit the dot-com boom and Classic', () => {
    for (const era of ['dotcom', 'classic']) {
      const s = start(era);
      for (const l of PRE_WEB.filter((x) => !/phone/.test(x))) expect(eraOnlyAllowsText(s, l), `${era}: ${l}`).toBe(true);
    }
  });

  it('web traffic needs something launched', () => {
    const s = start('classic');
    const line = PRE_WEB[0];
    expect(eraAllowsText(s, line)).toBe(false);
    addProduct(s, { name: 'Planio' });
    s.stats.launches = 1;
    expect(eraAllowsText(s, line)).toBe(true);
  });
});

describe('issue #2065: CEO phishing arrives with Classic', () => {
  it('the attack roll leaves phishing out of every early era, even with every other kind cooling down', () => {
    for (const era of ['preinternet', 'dotcom', 'web2']) {
      const s = start('preinternet');
      s.era = { id: era, since: 0 };
      expect(openCyberKinds(s), era).not.toContain('phishing');
      for (const k of ['credential_stuffing', 'ransomware', 'supply_chain', 'data_exfiltration']) s.flags[`cd_${INCIDENT_EVENT[k]}`] = s.week + 50;
      s.flags.cd_phishing_ceo = -1;
      expect(openCyberKinds(s), era).not.toContain('phishing');
    }
    expect(openCyberKinds(start('classic'))).toContain('phishing');
  });
});

describe('issue #2065: the category list in early starts', () => {
  it('a 1990 company sees its own categories and the one the dot-com boom brings, nothing dated decades ahead', () => {
    const s = start('preinternet');
    const out = categoryOutlook(s);
    expect(out.filter((c) => c.unlocked).map((c) => c.id).sort()).toEqual([...s.market.unlockedCategories].sort());
    expect(out.filter((c) => !c.unlocked)).toEqual([{ id: 'support', unlocked: false, arrives: 'With The Dot-com Boom' }]);
  });

  it('each early chapter shows the next chapter\'s categories by name, and web 2.0 shows what Classic opens', () => {
    const d = start('dotcom');
    const locked = categoryOutlook(d).filter((c) => !c.unlocked);
    expect(locked.map((c) => c.id).sort()).toEqual(['analytics', 'crm', 'design', 'devtools']);
    for (const c of locked) expect(c.arrives).toBe('With Web 2.0: The IE6 Years');
    const w = start('web2');
    const next = categoryOutlook(w).filter((c) => !c.unlocked);
    expect(next.map((c) => c.id).sort()).toEqual(Object.values(CATEGORIES)
      .filter((c) => c.unlockYear <= 2019 && !w.market.unlockedCategories.includes(c.id)).map((c) => c.id).sort());
    for (const c of next) {
      expect(CATEGORIES[c.id].unlockYear).toBeLessThanOrEqual(2019);
      expect(c.arrives).toBe('With Classic SaaS');
    }
  });

  it('from Classic on, every category is listed and a locked one names its year', () => {
    const s = start('classic');
    expect(categoryOutlook(s).map((c) => c.id).sort()).toEqual(Object.keys(CATEGORIES).sort());
    for (const c of categoryOutlook(s)) {
      expect(c.unlocked).toBe(s.market.unlockedCategories.includes(c.id));
      expect(c.arrives).toBe(c.unlocked ? null : String(CATEGORIES[c.id].unlockYear));
    }
  });
});
