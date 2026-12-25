// What the screens add to each ambition, by mission id: the line saying what the company becomes, and the
// picture of each stage of the thing it builds in the office.
export const AMBITION_LINES = {
  craft: 'The app people actually show their friends.',
  people: 'Juniors walk in. Seniors stick around.',
  growth: 'Robots earn the money while you nap.',
  trust: 'So reliable, customers forget you exist.',
};

// Said on the card before the choice, for the answers that cost the player something.
export const AMBITION_TAGS = {
  craft: 'The hardest one',
  growth: 'Easier, but a lower final score',
};

export const STAGES = 3;
export const stageArt = (id, stage) => `./icons/topics/ambition.${id}.${stage}.webp`;
