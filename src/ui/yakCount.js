import { importantChat } from '../yak-pacing.js';

// Whether a new message raises an unread count at a Yak level. Flavour never counts, so only #incidents,
// #wins and important posts light the dock, and a reply the pacer rushed out (priority), since it answers
// something the player is waiting on.
export const countsAsNew = (m, channel, level) => level !== 'off' && (m.priority === true || importantChat({ ...m, channel }));
