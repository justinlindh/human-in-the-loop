// What a company can be for (#3130): the words of each ambition and its steps. The rules are in src/sim/ambition.js
// and the numbers in B.ambition. t is a step's target, as a number; per is the monthly income a person, in dollars.
const num = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, ',');
const money = (n) => `$${Math.round(n / 1000)}K`;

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
      { name: (t) => `${t} seniors who joined as juniors`, rule: (t) => `Have ${t} seniors on the team who joined as juniors. Once you have, it counts for good.` },
      { name: () => 'A year, nobody burnt out', rule: (t) => `${t} weeks with nobody burnt out or checked out. The weeks add up.` },
      { name: () => 'A year at Meaning 75+', rule: (t) => `${t} weeks in the Agents era or later with the team's average Meaning at 75 or more. The weeks add up.` },
    ],
    chat: [
      'I just watched someone explain a thing I once explained to them. They did it better.',
      'I went looking for whoever is having a bad week. I found nobody. I checked the kitchen too.',
      'This was supposed to be a place where people grow. I looked up from my desk today, and it is.',
    ],
    closing: (state, { grown }) => (grown === 1 ? '1 senior who joined as a junior is still here.' : `${num(grown)} seniors who joined as juniors are still here.`),
  },
  trust: {
    note: null,
    steps: [
      { name: () => 'A year, no bad incident', rule: (t) => `${t} weeks in a row without a SEV1, SEV2 or SEV3 that nobody caught early.` },
      { name: (t) => `${num(t)} customers`, rule: (t) => `Have ${num(t)} customers at once.` },
      { name: () => '4 years, no bad incident', rule: (t) => `${t} weeks in a row without a SEV1, SEV2 or SEV3 that nobody caught early.` },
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
      { name: () => 'All agents at 100%', rule: () => 'Turn all six automation dials to 100%.' },
      { name: () => 'A year, all agents checked', rule: (t) => `${t} weeks with all six dials at 100% and people checking everything the agents do. The weeks add up.` },
      { name: (t, per) => `A year at ${money(per)} a person`, rule: (t, per) => `${t} weeks with all six dials at 100% and ${money(per)} of monthly income for each person on the team. The weeks add up.` },
    ],
    chat: [
      'All six dials are up. I pressed them one after the other and then I just stood there.',
      'Every agent has somebody looking over its shoulder. The agents say they find it motivating.',
      'We grew as fast as the tools allow. The tools have asked for a day off.',
    ],
    closing: () => 'The agents did the work. Somebody still has to press the button.',
  },
};

// goal: the words for each goal that B.ambition.starts names.
export const WAITS = {
  goal: { mrr_1m: 'Starts with your first $1M month' }, step1: 'Opens after step 1', agentsEra: 'Opens in the Agents era', agents: 'Starts when the agents arrive',
};
