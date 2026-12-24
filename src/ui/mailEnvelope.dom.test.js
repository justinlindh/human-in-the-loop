import { expect, it } from 'vitest';
import { unreadCount } from './mail.js';

const mail = (o = {}) => ({ id: 'm', kind: 'k', week: 10, from: { name: 'A' }, category: 'vendor', subject: 'Hi', body: 'x', read: null, options: [], expiresWeek: null, resolved: null, archived: false, ...o });
const letter = mail({ id: 'L', category: 'investor', subject: 'Offer', options: [{ label: 'Yes' }] });
const flavour = mail({ id: 'F' });

it('the envelope counts an unread letter only, until it is read', () => {
  expect(unreadCount({ week: 12, mail: [letter, flavour] })).toBe(1);
  expect(unreadCount({ week: 12, mail: [{ ...letter, read: 12 }, flavour] })).toBe(0);
});
