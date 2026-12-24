// Worker for the interruption check: plays each modelled game it is sent to its end and posts back what interrupted the player.
import { parentPort } from 'node:worker_threads';
import { simulatePacing } from '../../scripts/pace.js';

const LONGEST = 3000; // weeks: past the end of every start

parentPort.on('message', ({ startEra, speed, seed }) => {
  const { metrics } = simulatePacing({ startEra, speed, seed, bot: 'sensible', weeks: LONGEST });
  const { interruptions, runningMinutes, byKind } = metrics.asks;
  parentPort.postMessage({ startEra, speed, seed, interruptions, minutes: runningMinutes, byKind });
});
