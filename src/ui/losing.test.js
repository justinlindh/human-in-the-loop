import { describe, expect, it } from 'vitest';
import { B } from '../sim/balance.js';
import { customerChange } from '../sim/causes.js';
import { game as newGame, addProduct } from '../../tests/sim/helpers.js';
import { LOSING, averageNet, listOrder, losing, losingLine, monthLoss, repairLine, repairWeeks, shownLosing, supportAdvice, watchLosing } from './losing.js';

// A company with one online product to shape.
function game() {
  const s = newGame(1);
  const p = addProduct(s, { health: 100 });
  // Nobody can keep the products up, so a sick one keeps getting worse.
  s.ops.maintenanceShortfall = 1;
  return { s, p };
}
// Far more customers than it can keep, or few enough that it gains.
const shed = (p) => { p.customers = 1e7; p.mrr = 1e6; };
const grow = (p) => { p.customers = 0; };

describe('a product losing customers', () => {
  it('is an alarm when it is failing, and a fast loss by its share a month', () => {
    const { s, p } = game();
    shed(p);
    expect(customerChange(s, p.id).net).toBeLessThan(0);
    // A twentieth of its customers, and enough money to matter to the company.
    const steep = -p.customers * LOSING.fast / 4;
    expect(losing(s, p, steep)).toBe('fast');
    expect(losing(s, p, steep / 2)).toBe('calm');
    addProduct(s, { health: 100, mrr: p.mrr * 1000 });
    expect(losing(s, p, steep)).toBe('calm');
    expect(losingLine(s, { ...p, id: p.id }, 'calm')).toMatch(/fewer customers a month/);
    p.health = B.needsYou.health - 1;
    expect(losing(s, p)).toBe('alarm');
    expect(losingLine(s, p, 'alarm')).toMatch(/^Customers are leaving: about [\d,]+ a month \(\d+%\), \$[\d.,]+[KMB]? a month less\.$/);
  });

  it('says how long a repair takes, and when maintenance cannot help', () => {
    const { s, p } = game();
    const pace = B.pace;
    B.pace = { ...pace, enabled: true };
    try {
      grow(p);
      p.health = 20;
      p.baseHealth = 100;
      // Still getting worse: nothing is being repaired.
      expect(repairLine(s, p, null)).toBe('');
      s.ops.maintenanceShortfall = 0;
      expect(repairWeeks(s, p, 3)).toBeLessThan(repairWeeks(s, p, 1));
      expect(repairLine(s, p, null)).toMatch(/^Being repaired, (about \d+ weeks|more than a year)\.$/);
      p.health = p.baseHealth = 30;
      expect(repairLine(s, p, null)).toMatch(/^Often broken\. Maintenance can\u2019t get it any better/);
      p.boxed = {};
      expect(repairLine(s, p, null)).toBe('');
    } finally {
      B.pace = pace;
    }
  });

  it('is nothing for a product that gains', () => {
    const { s, p } = game();
    grow(p);
    expect(losing(s, p)).toBe(null);
  });

  it('drops an alarm the week the product is repaired', () => {
    const { s, p } = game();
    shed(p);
    p.health = 1;
    expect(shownLosing(s, p)).toBe('alarm');
    p.health = 100;
    expect(shownLosing(s, p)).not.toBe('alarm');
    grow(p);
    expect(shownLosing(s, p)).toBe(null);
  });

  it('keeps an alarm on a product still in trouble for four weeks without a loss, and no longer', () => {
    const { s, p } = game();
    shed(p);
    p.health = 1;
    expect(shownLosing(s, p)).toBe('alarm');
    grow(p);
    s.week += LOSING.holdWeeks;
    expect(shownLosing(s, p)).toBe('alarm');
    expect(losingLine(s, p, 'alarm')).toBe('Customers are leaving');
    s.week += 1;
    expect(shownLosing(s, p)).toBe(null);
  });

  it('calls a loss fast by the average of the last weeks, and starts again with a new version', () => {
    const { s, p } = game();
    const pace = B.pace;
    B.pace = { ...pace, enabled: true };
    try {
      grow(p);
      for (let i = 0; i < LOSING.averageWeeks; i++) { watchLosing(s); s.week += 1; }
      const gaining = averageNet(s, p);
      expect(gaining).toBeGreaterThan(0);
      // One bad week does not outweigh the good ones kept.
      p.customers = 40;
      p.health = 100;
      expect(losing(s, p, gaining)).toBe(null);
      expect(shownLosing(s, p)).toBe(null);
      p.version += 1;
      expect(averageNet(s, p)).toBe(customerChange(s, p.id).net);
    } finally {
      B.pace = pace;
    }
  });

  it('says a loss in round figures a month', () => {
    const { s, p } = game();
    shed(p);
    const n = monthLoss(s, p);
    expect(n.customers).toBe(Number((4 * -customerChange(s, p.id).net).toPrecision(2)));
    // This one loses a large share, so the quiet line carries the share and the money too.
    expect(losingLine(s, p, 'calm')).toMatch(n.steep ? /^About [\d,]+ fewer customers a month \(\d+%\), \$[\d.,]+[KMB]? a month less\./ : /^About [\d,]+ fewer customers a month\./);
    expect(losingLine(s, p, 'fast')).toMatch(/^Losing customers fast: about [\d,]+ a month \(\d+%\), \$[\d.,]+[KMB]? a month less\./);
  });

  it('offers hiring for support only after four short weeks', () => {
    const { s } = game();
    const pace = B.pace;
    B.pace = { ...pace, enabled: true };
    try {
      s.ops.supportShortfall = 0.4;
      watchLosing(s);
      expect(supportAdvice(s)).toEqual({ covered: 60, hire: false });
      s.week += LOSING.supportWeeks - 1;
      watchLosing(s);
      s.cash = 1e12;
      s.candidates = [];
      expect(supportAdvice(s).hire).toBe(false);
    } finally {
      B.pace = pace;
    }
  });

  it('puts alarms first as the list opens', () => {
    const { s, p } = game();
    const other = { ...p, id: 'other', customers: 0 };
    s.products = [other, p];
    shed(p);
    p.health = 1;
    expect(listOrder(s, s.products).map((x) => x.id)).toEqual([p.id, 'other']);
  });
});
