// What each temporary-effect key does, in the words a player reads on the Active effects card.
export const EFFECT_BLURB = {
  output: 'How fast everyone gets work done.',
  meaningRecovery: 'How quickly people get their sense of purpose back.',
  meaningDrain: 'How fast people lose their sense of purpose.',
  hype: 'How much buzz your campaigns build.',
  brandPerWeek: 'Brand gained each week.',
  churn: 'How many customers leave.',
  acquisition: 'How many new customers sign up.',
  staminaDrain: 'How fast people tire.',
  xp: 'How quickly people learn.',
  oversight: 'Hours people spend checking agent work.',
  rogueRisk: 'The chance an agent goes rogue.',
  attrition: 'How often people take outside offers.',
  boxDemand: 'How many boxed copies stores sell.',
};

export const effectBlurb = (key) => EFFECT_BLURB[key] ?? '';
