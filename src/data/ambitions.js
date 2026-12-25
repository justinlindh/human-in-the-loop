// What a company can be for (#3130): the words of each ambition and its steps. The rules are in src/sim/ambition.js
// and the numbers in B.ambition. t is a step's target, as a number; per is the monthly income a person, in dollars.
// before: the words of a step that asks for more than the company has when it starts, until then. t is the least it asks.
import { B } from '../sim/balance.js';

const num = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, ',');
const money = (n) => `$${Math.round(n / 1000)}K`;
const time = (weeks) => (weeks === 26 ? 'Half a year' : weeks === 52 ? 'A year' : weeks % 52 ? `${weeks} weeks` : `${weeks / 52} years`);

export const AMBITION_DATA = {
  craft: {
    note: 'Counts what people mostly made: engineering agents at 50% or less, from start to release',
    steps: [
      { name: (t) => `A release at ${t}+`, rule: (t) => `Release something that scores ${t} or more, a new product or an update.` },
      { name: (t) => `${t} new products at 8+`, rule: (t) => `Release ${t} new products that score 8 or more.` },
      { name: (t) => `${t} new products at 8+`, rule: (t) => `Release ${t} new products that score 8 or more. The ones from step 2 count.` },
    ],
    chat: [
      'Someone I have never met told me our software made their day. I asked them to say it again, slower.',
      'People keep showing our software to their friends. On purpose. Without us in the room.',
      'We said we would make software people love. I think we did. I am going to go and look at it for a while.',
    ],
    closing: () => 'People love it, and people made it.',
  },
  people: {
    note: null,
    steps: [
      { name: (t) => `${time(t)} with nobody burnt out`, rule: (t) => `${t} weeks with nobody burnt out or checked out. The weeks add up.` },
      {
        name: (t) => `${t} seniors who joined as juniors`, rule: (t) => `Have ${t} seniors on the team who joined as juniors. Once you have, it counts for good.`,
        before: { name: (t) => `At least ${t} seniors who joined as juniors`, rule: (t) => `Have ${t} seniors on the team who joined as juniors, or five more than you have when this step starts, whichever is more.` },
      },
      { name: (t) => `${time(t)} of meaningful work (Meaning ${B.ambition.meaning}+)`, rule: (t) => `${t} weeks with the team's average Meaning at ${B.ambition.meaning} or more. The weeks add up.` },
    ],
    chat: [
      'I went looking for whoever is having a bad week. I found nobody. I checked the kitchen too.',
      'I just watched someone explain a thing I once explained to them. They did it better.',
      'This was supposed to be a place where people grow. I looked up from my desk today, and it is.',
    ],
    closing: (state, { grown }) => (grown === 1 ? '1 senior who joined as a junior is still here.' : `${num(grown)} seniors who joined as juniors are still here.`),
  },
  trust: {
    note: null,
    steps: [
      { name: (t) => `${time(t)} with no bad incident`, rule: (t) => `${t} weeks in a row without a SEV1, SEV2 or SEV3 that nobody caught early.` },
      {
        name: (t) => `${num(t)} customers`, rule: (t) => `Have ${num(t)} customers at once.`,
        before: { name: (t) => `At least ${num(t)} customers`, rule: (t) => `Have ${num(t)} customers at once, or a quarter more than you have when this step starts, whichever is more.` },
      },
      { name: (t) => `${t / 52} clean years in total`, rule: (t) => `${t / 52} years in total without a SEV1, SEV2 or SEV3 that nobody caught early. One of those costs only the year you are in.` },
    ],
    chat: [
      'A customer wrote in to say that nothing is wrong. That was the whole email.',
      'I asked a customer what they think of us. They said they never have to. I am having that framed.',
      'We promised people they could count on us, and then they did. Nobody touch anything.',
    ],
    closing: () => 'So quiet that customers forgot to check.',
  },
  growth: {
    note: null,
    steps: [
      { name: (t) => `${t} new products in a year`, rule: (t) => `Release ${t} new products within 52 weeks, all of them after you picked this. What the agents built counts too.` },
      { name: (t) => `${time(t)} of every agent at 100% and checked`, rule: (t) => `${t} weeks with all six dials at 100% and people checking everything the agents do. The weeks add up.` },
      { name: (t, per) => `${time(t)} earning ${money(per)} a person a month`, rule: (t, per) => `${t} weeks with all six dials at 100% and ${money(per)} of monthly income for each person on the team. The weeks add up.` },
    ],
    chat: [
      'We shipped so much this year that I found one of our products by searching for it.',
      'Every agent has somebody looking over its shoulder. The agents say they find it motivating.',
      'We grew as fast as the tools allow. The tools have asked for a day off.',
    ],
    closing: () => 'The agents did the work. Somebody still has to press the button.',
  },
};

// Why a step doesn't count yet. era: the words for each era that B.ambition.eras may name.
export const WAITS = {
  after: (step) => `Opens after step ${step}`,
  era: { chatgbt: 'From the ChatGBT Moment on', agents: 'From the Agents era on', consolidation: 'From Consolidation on', plateau: 'From the Plateau on' },
};
