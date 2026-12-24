import { describe, expect, it } from 'vitest';
import { adjacencyWords } from './buildmode.js';
import { CATALOG } from './v2content.js';
import { B } from '../sim/balance.js';

describe('the water cooler effect words', () => {
  const desk = "This desk gets a little experience from the group's expert each week, with 2 or more people nearby";

  it('says what the cooler gives, with its price from the balance data', () => {
    const it = CATALOG.water_cooler;
    expect(it.costs[0]).toBe(B.cooler.price);
    expect(adjacencyWords({ gives: { key: 'knowledgeShare', value: B.cooler.share, to: 'desk', count: 3, radius: 3 } }))
      .toBe("3 desks in reach get a little experience from the group's expert each week, when 2 or more people are there");
    expect(adjacencyWords({ gives: { key: 'knowledgeShare', value: B.cooler.share, to: 'desk', count: 1, radius: 3 } }))
      .toBe("1 desk in reach gets a little experience from the group's expert each week, when 2 or more people are there");
    expect(adjacencyWords({ receives: [{ key: 'knowledgeShare', value: B.cooler.share }] })).toBe(desk);
  });

  it('says a second cooler in reach only once', () => {
    expect(adjacencyWords({ receives: [{ key: 'knowledgeShare', value: 0.02 }, { key: 'knowledgeShare', value: 0.02 }] })).toBe(desk);
    expect(adjacencyWords({ receives: [{ key: 'novelty', value: 0.03 }, { key: 'novelty', value: 0.03 }] })).toBe('This desk gets +6% new ideas');
  });

  it('keeps the cooler apart from the flat bonuses a desk also gets', () => {
    expect(adjacencyWords({ receives: [{ key: 'knowledgeShare', value: B.cooler.share }, { key: 'novelty', value: 0.04 }] }))
      .toBe(`This desk gets +4% new ideas. ${desk}`);
  });
});
