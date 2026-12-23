import { describe, expect, it } from 'vitest';
import { folderOf, unreadCount, hasOpenChoice, ageText, firstLine, threadOf, weeksLeft, letterArrived, mailOn } from './mail.js';
import { B } from '../sim/balance.js';

// Runs fn with the inbox flag set to `on`, then puts it back.
const withFlag = (on, fn) => {
  const had = Object.hasOwn(B.mail ?? {}, 'enabled');
  const prev = B.mail?.enabled;
  B.mail = { ...(B.mail ?? {}), enabled: on };
  try { fn(); } finally { if (had) B.mail.enabled = prev; else delete B.mail.enabled; }
};

const mail = (o = {}) => ({ id: 'm1', kind: 'k', week: 10, from: { name: 'A', org: 'B' }, category: 'vendor', subject: 'Hi', body: 'One.\n\nTwo.', read: null, options: [], expiresWeek: null, resolved: null, archived: false, ...o });
const state = (...m) => ({ week: 12, mail: m });

describe('folders and the badge', () => {
  it('files mail by state', () => {
    expect(folderOf(mail())).toBe('inbox');
    expect(folderOf(mail({ category: 'spam' }))).toBe('spam');
    expect(folderOf(mail({ resolved: { choice: 0, week: 11, replyText: 'ok' } }))).toBe('done');
    expect(folderOf(mail({ archived: true, category: 'spam' }))).toBe('done');
  });

  it('counts only unread letters that wait on an answer', () => {
    const options = [{ label: 'Yes' }];
    const s = state(mail({ id: 'a', options }), mail({ id: 'b', options, read: 11 }), mail({ id: 'c', options, category: 'spam' }), mail({ id: 'd', options, archived: true }), mail({ id: 'e' }));
    expect(unreadCount(s)).toBe(1);
    expect(unreadCount({ week: 1 })).toBe(0);
  });

  it('shows the envelope once a game holds mail while the inbox is off', () => {
    withFlag(false, () => {
      expect(mailOn({ mail: [] })).toBe(false);
      expect(mailOn(state(mail()))).toBe(true);
    });
  });

  it('shows the envelope in every game while the inbox is on', () => {
    withFlag(true, () => {
      expect(mailOn({ mail: [] })).toBe(true);
    });
  });
});

describe('text helpers', () => {
  it('words ages and weeks left', () => {
    expect(ageText(12, 12)).toBe('this week');
    expect(ageText(9, 12)).toBe('3w ago');
    const open = mail({ options: [{ label: 'x' }], expiresWeek: 15 });
    expect(hasOpenChoice(open)).toBe(true);
    expect(weeksLeft(open, 12)).toBe(3);
    expect(weeksLeft(mail(), 12)).toBe(null);
    expect(weeksLeft({ ...open, resolved: { choice: 0 } }, 12)).toBe(null);
  });

  it('puts the start of the body on one line for a row', () => {
    expect(firstLine('One.\n\nTwo.')).toBe('One. Two.');
    expect(firstLine('x'.repeat(200), 20)).toHaveLength(20);
  });
});

describe('threads', () => {
  it('lists the other letters of a thread, oldest first', () => {
    const a = mail({ id: 'm3', threadId: 't', week: 11 });
    const b = mail({ id: 'm1', threadId: 't', week: 9 });
    const c = mail({ id: 'm2', threadId: 'other' });
    expect(threadOf(state(a, b, c), a).map((m) => m.id)).toEqual(['m1']);
    expect(threadOf(state(a), mail())).toEqual([]);
  });
});

describe('the arrival sound', () => {
  const ev = (id) => ({ type: 'mail', mailId: id });
  it('plays for a letter that waits on an answer, and for no other mail', () => {
    const s = state(
      mail({ id: 'ask', options: [{ label: 'Yes' }], expiresWeek: 20 }),
      mail({ id: 'important', important: true }),
      mail({ id: 'plain' }),
      mail({ id: 'spam', category: 'spam', options: [{ label: 'Yes' }] }),
    );
    expect(letterArrived([ev('plain'), ev('ask')], s)).toBe(true);
    for (const id of ['important', 'plain', 'spam', 'gone']) expect(letterArrived([ev(id)], s)).toBe(false);
    expect(letterArrived([], s)).toBe(false);
  });
});
