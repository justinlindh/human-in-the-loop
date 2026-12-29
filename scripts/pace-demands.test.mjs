// node scripts/pace-demands.test.mjs : the counting, on hand-written logs.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { occurrences, readLog } from './pace-demands.js';

const company = { cash: 0, people: 5, products: 1, strain: 0, meaning: 0, customers: 0 };
const week = { type: 'week', t: 0, week: 1, company, staff: [] };
let sequence = 0;
const shown = (at, kind, id, x = {}) => ({ type: 'seen', transition: 'shown', kind, id, at, run: at, week: 1, sequence: ++sequence, ...x });
const row = (at, id, who) => shown(at, 'need', id, { group: 'strain', who });
const notice = (at, id) => shown(at, 'toast', id, { text: 'The printer jammed' });
const hidden = (line, at) => ({ ...line, transition: 'hidden', at, run: at });
const count = (lines) => occurrences([week, ...lines]).out.length;

describe('occurrences', () => {
  it('counts a shared row that changes its count twice and never leaves once', () => {
    const a = row(10, 'strain:1', 'p1'), b = row(100, 'strain:2', 'p1,p2'), c = row(200, 'strain:3', 'p1,p2,p3');
    assert.equal(count([a, b, hidden(a, 100), c, hidden(b, 200)]), 1);
  });
  it('counts a row that leaves for over 20 seconds and returns twice', () => {
    const a = row(10, 'strain:1', 'p1');
    assert.equal(count([a, hidden(a, 40), row(100, 'strain:1', 'p1')]), 2);
  });
  it('keeps a notice open while another copy of it is up', () => {
    const a = notice(10, 't1'), b = notice(12, 't2');
    assert.equal(count([a, b, hidden(a, 14), notice(60, 't3')]), 1);
  });
  it('counts a question dropped with no event, whatever called for it', () => {
    const settled = occurrences([week,
      { type: 'asked', key: 'ask:7', ask: { id: 7, kind: 'decision', ref: { eventId: 'on_call' } } },
      { type: 'action', action: { type: 'presentAsk', askId: 7 } },
      { type: 'closed', key: 'ask:7' },
    ]).settled;
    assert.equal(settled.get('dropped with no event: on_call'), 1);
  });
});

describe('readLog', () => {
  const read = (text) => {
    const dir = mkdtempSync(join(tmpdir(), 'pace-demands-'));
    try { writeFileSync(join(dir, 'log.jsonl'), text); return readLog(join(dir, 'log.jsonl')).length; }
    finally { rmSync(dir, { recursive: true, force: true }); }
  };
  it('drops a last line cut off anywhere and keeps a whole one', () => {
    assert.equal(read('{"t":1}\n{"type":"seen","comp'), 1);
    assert.equal(read('{"t":1}\n{"company":{"cash":1}'), 1);
    assert.equal(read('{"t":1}\n{"t":2}'), 2);
  });
  it('refuses a bad line before the last', () => assert.throws(() => read('{"t":\n{"t":2}\n')));
});
