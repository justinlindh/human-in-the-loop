// The inbox as the UI sees it (#17): folders, the unread count, thread lines and the sound rule. All of
// it is derived from state.mail; the UI never writes mail, it only dispatches readMail, answerMail and
// archiveMail.
import { B } from '../sim/balance.js';

// Category chips: a short name and an accent, so a sender reads at a glance.
export const MAIL_CATEGORY = {
  applicant: { label: 'Applicant', color: '#4f8cff' },
  partner: { label: 'Partner', color: '#34c38f' },
  customer: { label: 'Customer', color: '#ffb020' },
  vendor: { label: 'Vendor', color: '#9b6bff' },
  recruiter: { label: 'Recruiter', color: '#d98c5f' },
  investor: { label: 'Investor', color: '#3fb6b0' },
  invite: { label: 'Invite', color: '#5b6cff' },
  legal: { label: 'Legal', color: '#e5484d' },
  rival: { label: 'Rival', color: '#8a6fd1' },
  staff: { label: 'Staff', color: '#34c38f' },
  spam: { label: 'Spam', color: '#8b8394' },
};
export const categoryOf = (m) => MAIL_CATEGORY[m.category] ?? { label: 'Mail', color: '#8b8394' };

export const FOLDERS = [['inbox', 'Inbox'], ['spam', 'Spam'], ['done', 'Done']];

export const inboxOf = (s) => s?.mail ?? [];

// The envelope shows once the feature is on, or a game already holds mail.
export const mailOn = (s) => !!B.mail?.enabled || inboxOf(s).length > 0;

// Archived or answered mail is done; spam has its own folder; the rest is the inbox.
export function folderOf(m) {
  if (m.archived || m.resolved) return 'done';
  return m.category === 'spam' ? 'spam' : 'inbox';
}

// Mail that is waiting on an answer.
export const hasOpenChoice = (m) => !!m.options?.length && !m.resolved && !m.archived;

// The envelope is an archive, so only an unread letter that waits on an answer counts; everything else is
// read at leisure with no count, and spam never counts.
export const unreadCount = (s) => inboxOf(s).filter((m) => m.read == null && folderOf(m) === 'inbox' && hasOpenChoice(m)).length;

export const ageText = (week, now) => {
  const d = Math.max(0, Math.floor(now - week));
  return d === 0 ? 'this week' : `${d}w ago`;
};

// The start of the body on one line, cut to fit a list row.
export function firstLine(body, max = 90) {
  const t = String(body ?? '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

// The other letters in a mail's thread, oldest first: the reply-all pile reads as a column of short lines.
export function threadOf(s, m) {
  if (!m.threadId) return [];
  return inboxOf(s).filter((x) => x.threadId === m.threadId && x.id !== m.id).sort((a, b) => a.week - b.week || String(a.id).localeCompare(String(b.id), undefined, { numeric: true }));
}

// Weeks left to answer, or null.
export const weeksLeft = (m, now) => (m.expiresWeek != null && hasOpenChoice(m) ? Math.max(0, m.expiresWeek - Math.floor(now)) : null);

// Whether a tick's new mail makes a sound: only a letter that waits on an answer does (the envelope pulses and
// the letter has its own card in the panel); the rest sits quietly in the archive.
export const letterArrived = (events, s) => events.some((e) => {
  const m = e.type === 'mail' ? inboxOf(s).find((x) => x.id === e.mailId) : null;
  return !!m && m.category !== 'spam' && hasOpenChoice(m);
});
