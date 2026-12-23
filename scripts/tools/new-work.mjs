// Whether a PR gained work of its own between two heads, by the review queue's rule.
// Usage: node scripts/tools/new-work.mjs <owner/name> <judged sha> <head sha>
// Exit 0 when it did, 1 when it only merged main, 2 on bad usage or commits that can't be read.
import { newWork } from './review-queue.mjs';

const [repo, judged, head] = process.argv.slice(2);
if (!repo || !judged || !head) { console.error('usage: node scripts/tools/new-work.mjs <owner/name> <judged sha> <head sha>'); process.exit(2); }
const work = newWork(repo, judged, head);
process.exit(work === null ? 2 : work ? 0 : 1);
