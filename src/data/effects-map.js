// What the effects report (docs/effects/) says about rules that live in code rather than data: each entry
// names the balance.js value behind it, so the report prints the current number. Formats: 'pct' a fraction
// shown as a percent change, 'x100' a multiplier shown as a percent change, 'mult' a multiplier, 'num' a
// signed number, 'count' an unsigned number, 'share' a fraction shown as a percent, 'half' half of a fraction as a
// percent change.
export const POLICY_EFFECTS = {
  daily_standups: [['output', 'standupDailyOutput', 'pct'], ['know-how', 'standupIkBonus', 'pct'], ['meaning per speaker per standup', 'standupDailyMeaning', 'num']],
  async_standups: [['know-how', 'standupIkBonus', 'half'], ['share of speakers who post', 'asyncStandupPostChance', 'share']],
  pair: [['automation meaning drain', 'pairMeaningDrainMult', 'mult'], ['automation output', 'pairAutoMult', 'mult']],
  craft_fridays: [['output', 'craftFridaysOutput', 'x100'], ['meaning recovery a week', 'meaningRecovery.craftFridays', 'num']],
  blameless: [['XP per engineer when an outage clears', 'blamelessXp', 'num']],
  comprehension_reviews: [['project speed', 'comprehensionReviewSpeed', 'x100'], ['share of tech debt paid down a week', 'debtPaydownReviews', 'share']],
  apprenticeship: [['skill added to each junior candidate', 'apprenticeSkillBonus', 'num']],
  sabbatical: [['weeks away', 'sabbaticalWeeks', 'count'], ['meaning recovery a week while away', 'meaningRecovery.sabbatical', 'num']],
  no_crunch: [['energy lost to anything beyond a normal week', 'noCrunchStrainMult', 'mult'], ['output', 'noCrunchOutput', 'pct']],
  crunch: [['output', 'crunchOutput', 'pct'], ['extra energy lost a week on project or maintenance work', 'crunchStrain', 'count'], ['meaning drain', 'crunchMeaningDrain', 'num']],
  top_pay: [['chance an outside offer is taken', 'topPayAttrition', 'mult']],
  verify_masters: [['cost per boxed launch', 'preinternet.verifyCost', 'count'], ['reliability and maximum health per boxed launch', 'preinternet.verifyReliability', 'num'],
    ['deadline bonus given up per launch', 'preinternet.rushCash', 'count'], ['tech debt avoided per launch', 'preinternet.rushDebt', 'count']],
  office_upkeep: [['chance an outside offer is taken', 'upkeepAttrition', 'mult'], ['meaning recovery a week', 'upkeepMeaningRecovery', 'num']],
  ai_interviews: [['hiring fee', 'aiInterviews.feeMult', 'mult'], ['weeks between new candidate pools', 'aiInterviews.refreshWeeks', 'count'],
    ['extra candidates', 'aiInterviews.extraCandidates', 'count'], ['share of candidates whose own AI did the interview', 'aiInterviews.gamerChance', 'share'],
    ['brand per hire', 'aiInterviews.brandPerHire', 'num'], ['team meaning when switched on, once', 'aiInterviews.calibrateMeaning', 'num']],
  incentives: [['weeks between rewards', 'incentiveEveryWeeks', 'count'], ['output while a reward lasts', 'incentiveOutput', 'pct'], ["winner's meaning", 'incentiveWinnerMeaning', 'num'], ['envy for everyone else', 'incentiveEnvy', 'num'], ['awards between music nights once the ladder is climbed', 'incentiveMusicEvery', 'count']],
};

// Office item effect keys, as the report names them.
export const ITEM_EFFECT_LABELS = {
  batchRelief: 'duplication cost relief', retailDemand: 'retail demand',
  bannerAcquisition: 'dot-com customer acquisition',
  meaningRecovery: 'meaning recovery', staminaRecovery: 'energy recovery', output: 'output', burnoutResign: 'burnout resignations',
  staminaDrain: 'energy drain', novelty: 'novelty', knowledgeGain: 'learning speed', oversight: 'oversight hours',
  maintenanceNeed: 'maintenance needed', uptimeFloor: 'uptime floor', brandDecay: 'brand decay',
  nocCatch: 'early catches', outageFix: 'outage fixing', knowledgeShare: 'shared know-how',
  crunchStrain: 'extra tiredness from Crunch Mode',
};

// Trait and career path modifiers.
export const TRAIT_MOD_LABELS = {
  polish: 'polish', meaningDrain: 'meaning drain', meaningRecovery: 'meaning recovery', hype: 'hype', oversight: 'oversight', catch: 'bug catching',
  mentorBonus: 'mentoring', output: 'output', stamina: 'energy drain', features: 'features', reliability: 'reliability', resign: 'chance of resigning',
  novelty: 'novelty', xp: 'learning speed', debtPaydown: 'tech debt paydown', oversightMeaning: 'meaning from oversight',
  hardProblemNovelty: 'novelty from hard problems', brandPerWeek: 'brand a week', brandGain: 'brand gains', supportHours: 'support hours', churn: 'churn',
  postureFlat: 'security posture', outageFix: 'outage fixing', salesBoost: 'sales', acquisition: 'customer acquisition',
};

// Named conditions on a choice (`requires`) or a conditional effect (`cond`).
export const CONDITION_LABELS = {
  affordY2kConsultant: 'you can afford Clive’s triple rate',
  subjectCompliant: 'the product runs on a compliance-friendly model', trustedVendor: 'the last incident was on a trusted vendor',
  blameless: 'Blameless Postmortems is on', ik40: 'know-how is 40 or more', bestScore7: 'a live product scores 7 or more',
  sabbaticalPolicy: 'the Sabbatical Program is on', stage1: 'you have the Office Floor', affordConsultants: `you can afford the consultants`,
  noCraftRunning: 'no craft project is running', canBuyEspresso: 'an espresso machine can be bought', canUpgradeEspresso: 'the espresso machine can be upgraded',
  dealTakeable: 'a deal is open to you', expansionReady: 'the expansion is open', mentorAvailable: 'a mentor is free for them',
};

// Who or what an event is about (its `subject`).
export const SUBJECT_LABELS = {
  compatibleProduct: 'a live product with old-browser compatibility',
  randomStaff: 'anyone in', seniorStaff: 'a senior', juniorStaff: 'a junior', unmentoredJunior: 'a junior without a mentor',
  burnoutStaff: 'someone burnt out', coastingStaff: 'someone coasting', workingStaff: 'someone at work (not a founder)',
  automatedSenior: 'a senior whose work is at least half automated', mentorStaff: 'a mentor', founder: 'a founder',
  veteranStaff: 'a long-serving person', randomProduct: 'one of your live products', aiProduct: 'one of your live products with an AI model', boxedProduct: 'one of your live boxed products',
};

// Office item rules that live in code rather than in the item's effects, as (B) => text.
export const ITEM_RULES = {
  dotcom_banner: () => 'only available and effective during dot-com; unique',
  desk: (B) => `seats one person; every hire needs a free desk. From the Office Floor on, at most ${B.hqDeskCap}, plus ${B.expansionDeskStep} per expansion`,
  meeting_table: (B) => `with Daily Standups on, everyone in the weekly standup gains ${B.meetingTableXp} XP`,
  ambition_piece: () => 'comes with the first step of what the company is for; can be moved, never bought or sold; no effect',
};
