import { describe, it, expect, vi } from 'vitest';
import { createGame, dispatch, tick } from '../../src/sim/index.js';
import { makeCtx } from '../../src/sim/registry.js';
import { raiseDecision } from '../../src/sim/events.js';
import { startOutage, clearOutage } from '../../src/sim/incidents.js';
import { EVENTS } from '../../src/data/events.js';
import { addProduct, pinPacing } from './helpers.js';

// The predecessor's run ends having restored from backups (feat recorded, and a restore still waiting on an
// outage) and having outlasted its rival, with that feat recorded unless predecessor.recordRival is false.
const predecessor = vi.hoisted(() => ({ recordRival: true }));
vi.mock('../../src/sim/bots.js', async (importOriginal) => {
  const real = await importOriginal();
  return {
    ...real,
    runBot: (...args) => {
      const r = real.runBot(...args);
      const s = r.state;
      s.rival = { name: 'Rivo', founderName: 'Dana', logoColor: '#e5484d', categoryId: 'crm', strength: 50, status: 'dead' };
      s.flags.feats = { restored_from_backup: s.week - 30, ...(predecessor.recordRival ? { outlasted_rival: s.week - 20 } : {}) };
      s.flags.backupRestoreSeq = s.flags.outageSeq ?? 0;
      s.flags.rivalOutlastedWeek = s.week - 20;
      s.flags.trophyLines = 0;
      return r;
    },
  };
});

pinPacing({ quietEvents: false, askQueue: false, askExpiry: false });

const feats = (events) => events.filter((e) => e.type === 'featEarned').map((e) => e.featId);

describe('issue #547: a takeover starts with only the feats that still stand', () => {
  const s = createGame({ seed: 1, startEra: 'chatgbt', startMode: 'takeover' });

  it('keeps outlasted_rival while the rival is gone, and drops the predecessor restore', () => {
    expect(s.flags.feats).toEqual({ outlasted_rival: s.flags.rivalOutlastedWeek });
    expect('backupRestoreSeq' in s.flags).toBe(false);
    expect(s.flags.trophyLines).toBe(0);
  });

  it('emits no featEarned on the first tick', () => {
    const t = structuredClone(s);
    t.pendingDecision = null;
    expect(feats(tick(t))).toEqual([]);
  });

  it('lets the player earn restored_from_backup on their own breach', () => {
    const t = structuredClone(s);
    const p = addProduct(t);
    startOutage(makeCtx(t), { productId: p.id, kind: 'ransomware', severity: 4 });
    t.pendingDecision = null;
    expect(raiseDecision(makeCtx(t), 'ransomware', p.id)).toBe(true);
    const restore = EVENTS.ransomware.choices.findIndex((c) => c.label === 'Restore from backups');
    expect(dispatch(t, { type: 'resolveDecision', choice: restore }).ok).toBe(true);
    const ctx = makeCtx(t);
    clearOutage(ctx, '');
    expect(feats(ctx.events)).toEqual(['restored_from_backup']);
  });
});

describe('issue #547: a standing feat holds at hand-over even when the predecessor never recorded it', () => {
  predecessor.recordRival = false;
  const s = createGame({ seed: 1, startEra: 'chatgbt', startMode: 'takeover' });
  predecessor.recordRival = true;

  it('records it at the hand-over week and fires nothing on the first tick', () => {
    expect(s.flags.feats).toEqual({ outlasted_rival: s.week });
    const t = structuredClone(s);
    t.pendingDecision = null;
    expect(feats(tick(t))).toEqual([]);
  });
});
