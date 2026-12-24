import { describe, it, expect } from 'vitest';
import { backUpTitle, costPills, createResolutions, POSTMORTEM_IDS, tookText } from './incident.js';

const res = (productId, severity = 4) => ({ type: 'incidentResolved', productId, kind: 'db_wipe', severity, wentDown: true, weeks: 2, cost: { cash: 12400, brand: 3, customers: 210 }, responderIds: ['s1'], helped: ['a'], hurt: ['b'] });

describe('incident resolution', () => {
  it('writes costs as signed pills and leaves out zeros', () => {
    expect(costPills({ cash: 12400, brand: 3, customers: 210 })).toEqual(['-$12.4K', 'Brand -3', '-210 customers']);
    expect(costPills({ cash: 0, brand: 0, customers: 1 })).toEqual(['-1 customer']);
  });

  it('treats the attack follow-up and rogue-agent SEV decisions as postmortems, not attack alarms', () => {
    expect(POSTMORTEM_IDS.has('incident_postmortem')).toBe(true);
    expect(POSTMORTEM_IDS.has('agent_db_wipe')).toBe(true);
    expect(POSTMORTEM_IDS.has('ransomware')).toBe(false);
  });

  it('heads a postmortem with its product\'s newest resolution', () => {
    const r = createResolutions();
    r.add(res('p1')); const newest = res('p1', 5); r.add(newest); r.add(res('p2'));
    expect(r.forDecision({ eventId: 'agent_db_wipe', subjectId: 'p1', vars: {} })).toBe(newest);
    expect(r.forDecision({ eventId: 'ransomware', subjectId: 'p1', vars: {} })).toBe(null);
  });

  it('falls back to the decision\'s own vars, once per decision, and not while that product is still down', () => {
    const r = createResolutions();
    const d = { eventId: 'incident_postmortem', subjectId: 'p9', vars: { incidentWeeks: 3, incidentCost: { cash: 5 }, incidentResponders: ['s2'], incidentHelped: ['h'], incidentHurt: ['x'] } };
    const s = { flags: { lastIncident: { productId: 'p9', severity: 4, weeks: 3, cost: { cash: 5 } } } };
    const a = r.forDecision(d, s);
    expect(a).toMatchObject({ weeks: 3, severity: null, responderIds: ['s2'], helped: ['h'], hurt: ['x'] });
    expect(r.forDecision(d, s)).toBe(a);
    expect(r.forDecision({ eventId: 'incident_postmortem', subjectId: 'p9', vars: {} }, { outage: { productId: 'p9' } })).toBe(null);
  });

  it('claims only the downtime and severity it knows of', () => {
    const s = { products: [{ id: 'p1', name: 'Ledger' }] };
    const head = (r) => backUpTitle(s, r);
    expect(head(res('p1'))).toBe('Ledger is back up · SEV2');
    expect(tookText(s, { productId: 'p1', wentDown: true, weeks: 0 })).toBe('Fixed within the week');
    expect(head({ ...res('p1'), wentDown: false })).toBe('No outage for Ledger · SEV2');
    expect(tookText(s, { productId: 'p1', wentDown: false, weeks: 0 })).toBeNull();
    const own = { incidentWeeks: 0, incidentCost: {}, incidentHelped: [], incidentHurt: [] };
    const decision = (vars) => ({ eventId: 'agent_db_wipe', subjectId: 'p1', vars });
    const last = { flags: { lastIncident: { productId: 'p1', severity: 5, weeks: 0, wentDown: true } } };
    const old = createResolutions().forDecision(decision(own), last);
    expect([head(old), tookText(s, old)]).toEqual(['The Ledger incident is over', null]);
    const told = createResolutions().forDecision(decision({ ...own, incidentKind: 'db_wipe', incidentSeverity: 3, incidentDown: false }), last);
    expect(head(told)).toBe('No outage for Ledger · SEV3');
  });

  it('says a shut down product was shut down, not that it is back, and leaves the time out', () => {
    const s = { products: [{ id: 'p1', name: 'Inbox', killed: true }] };
    for (const weeks of [0, 2]) {
      const r = { ...res('p1'), weeks };
      expect([backUpTitle(s, r), tookText(s, r)]).toEqual(['Inbox was shut down · SEV2', null]);
    }
  });

  it('claims neither "no outage" nor "back up" for a product that is down', () => {
    const s = { products: [{ id: 'p1', name: 'Flow' }], outage: { productId: 'p1' } };
    expect(backUpTitle(s, { ...res('p1'), wentDown: false })).toBe('The Flow incident is over · SEV2');
    expect(backUpTitle(s, res('p1'))).toBe('The Flow incident is over · SEV2');
  });

  it('keeps a waiting postmortem\'s own figures when the product has had another incident since', () => {
    const r = createResolutions();
    const first = res('p1');
    r.add(first); r.add({ ...res('p1', 5), weeks: 6 });
    const d = { eventId: 'agent_db_wipe', subjectId: 'p1', vars: { incidentWeeks: 2, incidentCost: first.cost, incidentResponders: ['s1'], incidentHelped: ['a'], incidentHurt: ['b'] } };
    expect(r.forDecision(d)).toBe(first);
    const gone = { ...d, vars: { ...d.vars, incidentWeeks: 9 } };
    expect(r.forDecision(gone, { flags: { lastIncident: { productId: 'p1', severity: 5, weeks: 6 } } })).toMatchObject({ weeks: 9, severity: null });
  });
});
