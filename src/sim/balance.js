// Every tunable number in the simulation. Tune here, nowhere else.
export const B = {
  preinternet: {
    weeks: 156, startYear: 1990, endYear: 1997,
    batches: [100, 500, 1000], unitCost: 8, price: 250, retailerShare: 0.3, leadWeeks: 2,
    returnScore: 6, returnEvery: 20, valuationWeeks: 52, patchPerCustomer: 2, patchCap: 10000,
    verifyCost: 2000, verifyReliability: 5, rushDebt: 3, rushCash: 3000,
    // Weeks the team waits for the player before ordering the smallest batch: after a launch with no order, and
    // after a sell-out with nothing ordered.
    firstOrderWeeks: 2, soldOutWeeks: 4,
    // At the shelf clearance the retailer keeps shelfWeeks of copies at the rate sold since the first delivery.
    buybackShare: 0.2, buybackCap: 8000, buybackDelayWeeks: 4, shelfWeeks: 8, cdWeek: 78, cdCost: 4000, cdCapacity: 0.25,
    duplicatorCosts: [3000, 6000, 12000], duplicatorRelief: [0.1, 0.2, 0.3],
    shelfCosts: [2000, 4000, 8000], shelfDemand: [0.1, 0.15, 0.2],
    launchReward: { cash: 5000, brand: 2 }, botPatchHealth: 50,
    // Mean weeks an installed copy lasts before its owner wants the new version (the upgrade cycle).
    upgradeWeeks: 520,
  },
  web2: {
    weeks: 208, startYear: 2003, endYear: 2019,
    workMult: 1.20, whispererWorkMult: 1.08, legacyLaunches: 3,
    qaCost: 8000, qaDebt: -5, sandboxCost: 5000, sandboxDebt: -2, exceptionDebt: 5,
    pngCost: 1000, pngPolish: 3, eventWeight: 2, eventCooldown: 52, chatterEvery: 13,
    launchReward: { cash: 5000, brand: 2 },
  },
  y2k: {
    year: 1999, onCallQuarter: 4, contractPoints: 40, contractFee: 18000, contractLimit: 3,
    consultantRate: 3000, consultantMultiplier: 3,
    gatherSeconds: 5, countdownSeconds: 5, anticlimaxSeconds: 3, invoiceSeconds: 5,
    propWeeks: 2,
  },
  dotcom: {
    weeks: 208, startYear: 1997, endYear: 2003,
    boomWeek: 26, ipoWeek: 78, warningWeek: 104, bustWeek: 156,
    boomAcquisition: 1.25, bustAcquisition: 0.65, floatCash: 180000, privateBrand: 2,
    retainCostCap: 20000, retainCashShare: 0.1, retainLoss: 0.1, preserveLoss: 0.25,
    floatCostCap: 50000, floatCashShare: 0.2,
    bannerCosts: [3000, 6000, 12000], bannerAcquisition: [0.05, 0.1, 0.15],
    launchReward: { cash: 5000, brand: 1 }, survivorReward: { cash: 10000, brand: 2 },
    sockCost: 3000, sockHype: 5, sockWeight: 2, sockCooldown: 52, chatterEvery: 13,
    // What a 1990 company pays into its pension fund each week of the bust, in weekly payrolls at the warning (B.pace).
    pensionPayrolls: 2.5,
  },
  momentTalkRadius: 4,
  momentTalkLines: 2,
  momentSpeechQueueMax: 24,
  momentSpeechMaxAge: 45,
  momentSpeechGap: 1,
  momentSpeechStartDelay: 1,
  momentTalkMemory: 24, partyTalkGapWeeks: 6,
  // marketWeekCap: the calendar week (from 2019) after which market difficulty stops growing: the end of a Classic career.
  runWeeks: 1040, anniversaryWeek: 1040, marketWeekCap: 1040, retireFromWeek: 520, startBrand: 5, runwayLoseWeeks: 8, maxHistory: 800,
  salary: { junior: 900, mid: 1600, senior: 2600 }, hireFeeWeeks: 2,
  candidateRefreshWeeks: 4, candidateCount: 5,
  // Level-ups in one week that earn a team growth line in #wins.
  growthDigestMin: 3,
  // Level and training entries kept in a person's growth history; milestones are kept for good.
  growthHistoryMax: 20,
  // Weeks between one training and the next for the same person, whichever program they take.
  trainingGapWeeks: 26,
  // What training brings back. rolls: how likely each skill rise is, from 0 up (a workshop adds 1). A breakthrough is
  // rare, at most one per breakthroughGapWeeks in the company, and certain at breakthroughSure returns without one;
  // breakthroughTrait is how often it is a trait instead of a rise of breakthroughSkill. idea: how often a return
  // brings a product idea, at most one per ideaGapWeeks, from the pairs with a fit of ideaFit or more.
  training: {
    rolls: [1, 2, 4, 2, 1], meaning: { conference: [7, 13] },
    breakthrough: 0.08, breakthroughGapWeeks: 52, breakthroughSure: 15, breakthroughTrait: 0.5, breakthroughSkill: 8,
    idea: { conference: 0.15, course: 0.1 }, ideaGapWeeks: 26, ideaFit: 1.2,
  },
  // Big trainings, learning at work and the conference that gives only Meaning. Off, the three programs above apply.
  bigTraining: {
    enabled: true,
    // From how many people it opens. A new set of `offers` trainings every offerWeeks. One in `oneIn` people can go,
    // and the same person again after againWeeks at home.
    opensAt: 5, offers: 3, offerWeeks: 26, oneIn: 3, againWeeks: 52,
    // people: the most who can go. cost: for each. skill, meaning: the least and most each gains. worthFrom: offered
    // when somebody could gain this many points. idea: how likely each brings a product idea; groupIdea: once for all of
    // them, as is brand. breakthrough: one for sure. fromStaff: offered from this many people, one such training at a time.
    trainings: {
      shipping_school: { people: 4, weeks: 6, cost: 10000, skill: [10, 14], worthFrom: 5, idea: 0.1 },
      design_school: { people: 4, weeks: 6, cost: 10000, skill: [10, 14], worthFrom: 5, idea: 0.1 },
      reliability_camp: { people: 4, weeks: 6, cost: 10000, skill: [10, 14], worthFrom: 5, idea: 0.1 },
      idea_lab: { people: 4, weeks: 6, cost: 10000, skill: [10, 14], worthFrom: 5, idea: 0.1 },
      masterclass: { fromStaff: 10, people: 1, weeks: 10, cost: 30000, skill: [10, 14], worthFrom: 5, idea: 0.1, breakthrough: true },
      grand_tour: { fromStaff: 10, people: 4, weeks: 4, cost: 12000, skill: [3, 5], worthFrom: 3, meaning: [10, 16], brand: 2, groupIdea: 0.5 },
    },
    // time: the share of everybody's work that a level takes. xpAYear: XP on top of what work gives. The level can
    // change every learningGapWeeks.
    learning: {
      none: { time: 0, skillAYear: 0, xpAYear: 0 },
      little: { time: 0.0125, skillAYear: 1, xpAYear: 60 },
      regular: { time: 0.025, skillAYear: 2, xpAYear: 90 },
      lot: { time: 0.0375, skillAYear: 3, xpAYear: 120 },
    },
    learningGapWeeks: 13,
    // For somebody under `below` Meaning, once in gapWeeks.
    conference: { cost: 8000, weeks: 1, meaning: [7, 13], below: 50, gapWeeks: 26 },
  },
  xpPerLevel: 60, xpPerWeekWorking: 8, promoteMidLevel: 5, promoteSeniorLevel: 10, maxLevel: 20,
  juniorXpAutomationPenalty: 0.7, mentorXpMult: 2.2,
  // A person's level: the work they get done is 1 at level `par`, and `perLevel` more for each level above it.
  // Know-how, 0 to 100, is `base` and `perLevel` for each level.
  levelOutput: { par: 10, perLevel: 0.01 }, knowHow: { base: 40, perLevel: 4 },
  // A job's main skill multiplies what someone gets done in it: 1 at skill `par`, `slope` percent for each point away
  // from it, `least` at the bottom. What good people add on top of that starts at skill goodSkillFrom.
  jobSkill: { par: 70, slope: 2, least: 0.2 }, goodSkillFrom: 30,
  basePoints: 4, pointsPerLevel: 1.1,
  roleWeights: {
    engineer: { features: 0.45, reliability: 0.35, novelty: 0.1, polish: 0.1 },
    designer: { features: 0.2, reliability: 0, novelty: 0.3, polish: 0.5 },
    marketer: { features: 0, reliability: 0, novelty: 0.3, polish: 0.1 },
    security: { features: 0, reliability: 0.4, novelty: 0, polish: 0 },
    support: { features: 0.05, reliability: 0.1, novelty: 0, polish: 0.1 },
    sales: { features: 0.05, reliability: 0, novelty: 0.05, polish: 0 },
  },
  seniorityOutput: { junior: 0.6, mid: 1.0, senior: 1.45 },
  hardProblemNovelty: 6, craftFridaysOutput: 0.9, comprehensionReviewSpeed: 0.85,
  autoEngPoints: 45, autoEngWeights: { features: 0.55, reliability: 0.25, novelty: 0.05, polish: 0.15 },
  autoOpsMaintenance: 60, autoQaReliability: 0.3,
  pairAutoMult: 0.6, pairMeaningDrainMult: 0.3,
  oversightHoursPerLevel: { engineering: 20, support: 14, sales: 8, marketing: 6, qa: 10, ops: 24 },
  oversightHoursPerPerson: 20,
  // Agents cost their plain price when everything is checked at evenRigor, and perPoint less for each point above it.
  checkingCost: { evenRigor: 70, uncheckedRigor: 40, perPoint: 0.01 },
  supportHoursPerCustomer: 1 / 150, supportHoursPerPerson: 40, autoSupportHours: 400,
  // Sales: what each full-strength seller adds to the share of possible customers who join, and to what every online
  // product earns when they are as good as it gets. Only teamCounted sellers' worth counts, and the same for marketers.
  salesCloseBoostPerPerson: 0.012, autoSalesBoost: 0.008, salesPriceLift: 0.01, teamCounted: 5,
  // A bigger company earns less from each online customer, and unanswered support costs it more of them: `price` off
  // what they pay and `support` on supportShortfallChurn, from nothing at `from` monthly revenue to all of it `span` later.
  // A company saved before this rule grows into it over easeWeeks, and hears about it when the price cut is noticePrice or more.
  companySize: { from: 50000, span: 450000, price: 0.15, support: 1, easeWeeks: 13, noticePrice: 0.01 },
  meaningDrain: { junior: 0.6, mid: 1.1, senior: 1.8 }, meaningBaseRecovery: 0.35,
  meaningRecovery: { mentor: 1.2, mentee: 0.6, hardProblem: 1.6, craft: 1.1, sabbatical: 4, oversight: 0.4, craftFridays: 0.5 },
  meaningGrind: 0.22, meaningGrindPerHead: 0.02, meaningCeilingBand: 50,
  yearlyRaise: 0.04, modelCostMult: 2, autoCostMult: 0.6, overheadFreeHeadcount: 12, overheadPerHead: 300, staleChurn: 0.012,
  meaningCatchBonus: 12, meaningAwardBonus: 8, meaningLaunchBonus: 4,
  coastingBelow: 35, burnoutBelow: 15, coastingOutput: 0.6, burnoutOutput: 0.2,
  resignChance: { coasting: 0.01, burnout: 0.07 }, burnoutWeeksBeforeResign: 3, sabbaticalWeeks: 4,
  ikBaseline: 1.35, ikPerProduct: 0.68,
  debtFromEngAuto: 0.8, debtFromQaAuto: 0.35, debtFromOpsAuto: 0.3, debtPerProduct: 0.04,
  // Project work adds debt per builder-week, weighted by seniority; paydowns are shares of the current debt
  // a week, so debt settles where inflow and paydown meet. The Big Refactor clears a share when it ships.
  debtPerBuildWeek: 0.12, debtBuildWeight: { junior: 1.6, mid: 1, senior: 0.4 }, debtCrunchMult: 1.5,
  debtPaydownPerSeniorEng: 0.004, debtPaydownMaintenance: 0.002, debtPaydownReviews: 0.027, debtRefactorShare: 0.6,
  debtFromDeparturePerKnowledge: 0.12, debtLowIkThreshold: 40, debtLowIkRate: 0.03,
  sizes: {
    small: { points: 400, cost: 2000, minStage: 0 },
    medium: { points: 1000, cost: 8000, minStage: 0 },
    large: { points: 2400, cost: 25000, minStage: 1 },
  },
  pointsGrowthPerYear: 0.1, expectationGrowth: 0.1, expectationYearsCap: 5, reviewNoise: 0.9, balancePenaltyBelow: 0.08, balancePenalty: 0.8,
  qualityBase: 0.5, autoQualityBase: 0.3, autoQualityPerCap: 0.6, autoAssistQuality: 0.9,
  reviewBase: 6.1, reviewScale: 4.1, fitScoreScale: 3.3, reviewsReliabilityBonus: 0.1, updateDropWarn: 0.5,
  // A new product scoring `hit` or more, or under `flop`, gets the launch card wherever it launches (launch-note.js).
  // updateNotes: an update leaves a note too, which says what it changed.
  launchCard: { hit: 9, flop: 5, updateNotes: true },
  // The line that says why a launch scored what it did, in review points: from `good` up a new product names what
  // helped it, below that whatever cost it `heldBack` or more; an update that moved by `same` or less is about as good
  // as the last version; a part that did less than `noticed` is never named.
  scoreReason: { good: 8, heldBack: 0.3, same: 0.2, noticed: 0.05 },
  // updateKeeps: the share of a product's own work that is left once an update's work is added.
  migrationPoints: 250, updatePointsMult: 0.3, updateKeeps: 0.6, refactorPoints: 450, craftPoints: 320,
  appealExp: 1.5, noveltyAppealPer: 1 / 6, appealScale: 5, sizeAppeal: { small: 1, medium: 1.4, large: 2 }, incumbentStrengthGrowth: 0.03, cloneStrength: 60,
  marketScale: 0.15, adoptionStart: 0.4, adoptionPerYear: 0.06, incumbentErosion: 0.002, erosionScore: 8, candidateSkillPerYear: 2.5,
  acquisitionRate: 0.04, hypeAcquisition: 0.0012,
  baseChurn: 0.008, minChurn: 0.002, churnBrandRelief: 0.00004, wrapperChurn: 0.02, supportShortfallChurn: 0.02, outageChurn: 0.05,
  maintenancePerProduct: 3, maintenancePerCustomer: 1 / 4000, healthDecay: 6, healthRecovery: 1, uptimeFloor: 0.5,
  noveltyDecay: 0.08, updateFreshness: 3, enterpriseComplianceMult: 0.75,
  hypeDecay: 0.08, brandDecay: 0.03, brandDecayRate: 0.012, marketerHypePerWeek: 1.2, autoMarketingHype: 0.4,
  // A campaign brings `base` of its hype and brand with nobody on marketing, `perMarketer` more for each full-strength
  // marketer, `most` at best. marketingAppeal: how much more appealing a marketer as good as it gets makes every product.
  campaignTeam: { base: 0.7, perMarketer: 0.3, most: 2.5 }, marketingAppeal: 0.03,
  // Who a product is for. need: the share of the work, in percent, that each audience's strength asks for. hype and
  // brand: what their campaign brings in all, over hypeWeeks and brandWeeks. It costs incomeWeeks of revenue and at
  // least `cost`; an update repeats it for free at `update` of its strength. By asks met, 0 to 3: campaign multiplies
  // what it brings, sells the product's appeal. brandHealth: the product health up to which its campaign brings no
  // brand, and the one from which it brings all of it. botRight: how often a careful bot picks the best fit.
  audience: {
    enabled: true, need: { everybody: 27, fans: 14, companies: 26 },
    hype: { everybody: 50, fans: 35, companies: 20 }, hypeWeeks: 6, brand: { everybody: 19, fans: 26, companies: 31 }, brandWeeks: 26, brandHealth: [20, 60],
    cost: 5000, incomeWeeks: 1, update: 0.2, campaign: [0.4, 0.7, 1.1, 1.4], sells: [0.8, 0.93, 1.05, 1.15], botRight: 0.75,
  },
  autoMarketingBrandPenalty: 0.6, wrapperGap: 2.5, wrapperBrandHit: 4,
  showHnEveryWeeks: 6, cloneChanceBase: 0.012, cloneChanceYearGrowth: 0.35, cloneDecay: 0.01,
  copyDelayWeeks: [26, 52], copyNoveltyMult: 0.5, copyIncumbentMult: 1.08,
  vendorReleaseEveryWeeks: 26, vendorCapabilityStep: 7, deprecateChance: 0.5, priceHikeChance: 0.08,
  migrationDeadlineWeeks: 26, missedMigrationHealth: 3, priceHikeMult: 1.3,
  rogueBase: 0.015, rogueShortfallFloor: 0.08, catchBase: 0.75, catchMax: 0.95, caughtDamageMult: 0.2,
  // The NOC (#342): Security staff for a full humans crew; the agents' catch multiplier, the chance they misread
  // an incident, and the weeks between switching modes.
  nocCrew: 3, nocAgentCatch: 1.5, nocMisreadChance: 0.15, nocSwitchWeeks: 26,
  // The water cooler (#1640): staff in the office whose seats are within `radius` tiles form its crowd; with two
  // or more, each gains `share` xp a week for every level the crowd's most experienced member is above them, at most
  // `maxGain`. A gain of `notifyGain` or more says "Context shared", at most once per cooler per `notifyWeeks`.
  cooler: { price: 1500, radius: 3, share: 0.2, maxGain: 2, notifyGain: 1, notifyWeeks: 8 },
  // The office robot (#178). Item effects live in items.js; these are its moods.
  //   plantBoost: Potted Plant adjacency multiplier from level 2. breakChance: a week, x l3BreakMult at level 3.
  //   grumbleFrom / sabotageFrom: automation share where grumbling and sabotage start; refuseExposure: how automated
  //   someone's own job is before they refuse its coffee. sabotageChance: a week at full automation, scaled from
  //   sabotageFrom; googlyMult once it has eyes. calmWeeks: no sabotage after a blameless meeting or a party.
  //   fixesForTrait: slaps that earn Percussive Maintenance. fixMeaning: meaning for a same-week fix. grumbleChat / fondChat: a week, a line in #random.
  robot: {
    plantBoost: 1.25, breakChance: 0.02, l3BreakMult: 0.6, grumbleFrom: 0.3, sabotageFrom: 0.6, refuseExposure: 0.5,
    sabotageChance: 0.04, googlyMult: 0.5, calmWeeks: 26, fixesForTrait: 2, fixMeaning: 2, grumbleChat: 0.08, fondChat: 0.03,
  },
  ransomFloor: 10000, ransomCap: 400000, ransomCashShare: 0.2, ransomMrrMonths: 0.5, ransomMaxCashShare: 0.6,
  cyberGraceWeeks: 26, cyberBase: 0.006, cyberPerMrr: 0.00000004, cyberMax: 0.12,
  // Once an attack lands, the attack roll skips that kind for this many weeks, so one attack can't repeat in a burst.
  cyberCooldownWeeks: 104,
  // For cyberCalmWeeks after an attack raises a card, attacks of any kind land at cyberCalmSeverity at most, which
  // raises none.
  cyberCalmWeeks: 52, cyberCalmSeverity: 3,
  incidentCashPerSeverity: 4000, incidentCashYearGrowth: 0.3, outageMinSeverity: 3,
  posturePerPerson: 10.88, postureAudit: 20, postureAuditDecay: 0.4, postureTooling: 12, postureDebtPenalty: 0.5,
  auditCost: 15000, toolingWeekly: 900, consultantCost: 45000, founderFixMult: 1.5, bridgeOfferCooldownWeeks: 26,
  outageComplexityPerProduct: 0.2, fixersCounted: 3,
  postmortemWeeks: 1, postmortemQueueMax: 6, postmortemSeverity: 4, postmortemDebt: 5, postmortemXp: 15, postmortemMeaning: 2, patchDebt: 3, incidentDebtLineMult: 1.3, incidentSprawlLine: 4,
  outageCollapseWeeks: 6, collapseMrrShare: 0.5, collapseIkBelow: 20,
  gpuWeeklySelfHost: 1200, randomEventChance: 0.22, heldRollsMax: 2, deskStageWaitWeeks: 4,
  standupDailyOutput: -0.03, standupDailyMeaning: 0.3, standupIkBonus: 0.1, meetingTableXp: 0.5,
  // Emoji reactions by a post's weight: routine chatter and replies rarely get any (one or two when they do),
  // and a trivial post now and then gets a pile of one emoji as a joke. Big posts use reactionMax.
  reactions: { routineChance: 0.3, routineSecond: 0.25, replyChance: 0.12, pileOnChance: 0.012, pileOnMin: 6, pileOnMax: 10 },
  // Advisors (#808): runway tiers in weeks, debt tiers, the share of team knowledge one person holds, weeks
  // before an unused policy is worth a word (and for how long), how long a new era is, and how rarely an urgent line is pushed unprompted.
  // NEEDS YOU warnings: runway at runwayWeeks or fewer, a live product under `health` health that holds at
  // least `revenueShare` of the company's revenue, and agents nobody checks whose chance of going wrong
  // (rogueRisk over every function) is oversightRisk a week or more. The crew of a release (flags.releaseCrew) has
  // crewBreatherWeeks before the tray says that they have nothing to do.
  needsYou: { runwayWeeks: 8, health: 40, revenueShare: 0.1, oversightRisk: 0.002, crewBreatherWeeks: 3 },
  // Why a product is failing (#2248): a cause is named when it costs minShare or more of the product's steady
  // revenue, `shown` at most, and moves up only when moveUp times the one above it; `helpers` people at most. A
  // product feels old once it has lost staleLoss freshness since its last release. Thin upkeep on a boxed product
  // costs what wearWeeks of wear would. A boxed product's cause shows its average weekly cost over costWeeks.
  causes: { minShare: 0.05, staleLoss: 2, wearWeeks: 13, costWeeks: 52, shown: 3, moveUp: 1.2, helpers: 4 },
  // The "Falling" mark, what an update brings and how old products fade (#3457). Off, a product shows its week's
  // direction, every update brings updateFreshness and age costs only freshness.
  falling: {
    enabled: false,
    // The mark comes on at a loss of `on` and goes off under `off`: online the share of the customers lost in `weeks`,
    // boxed the drop in the average week's sales against the `weeks` before, from saleWeeks weeks with sales on. share:
    // the product's part of the product income, over incomeWeeks. turnedWithin: an update that came out under the mark
    // turned the product around when it grows again this many weeks after it, or sooner.
    online: { weeks: 4, on: 0.05, off: 0.025, turnedWithin: 13 },
    boxed: { weeks: 13, on: 0.15, off: 0.07, saleWeeks: 4, turnedWithin: 26 },
    share: { on: 0.05, off: 0.025 }, incomeWeeks: 4,
    // Weeks after an outage, and after a boxed release, in which no mark comes on.
    outageWeeks: 4, boxedReleaseWeeks: 26,
    // An update gives back `base` freshness, and up to `crew` more by how right its crew is: 0 at an average skill of
    // skill[0], 1 at skill[1]. Sooner than fullAfter weeks after the last release only that share of it.
    freshness: { base: 2, crew: 6 }, skill: [60, 95], fullAfter: 26,
    // From this much of a right crew up the new version never scores under the last; 0 is every crew.
    keepsScore: 0,
    // The freshness an update must give back for updatePreview to call it more than a little.
    outlook: { some: 3.5, good: 5 },
    // Who the game suggests for an update, all with `good` or more in the skill it needs: up to `most` who can be spared,
    // as long as maintenance stays at most `short` short. Under `least`, the best on new products make up the number.
    // better: how many better ones it names.
    suggest: { good: 75, most: 3, least: 2, better: 3, short: 0.05 },
    // From `from` weeks after the last release, a step every `every` weeks. An online product loses `churn` more of its
    // customers a week per step, a boxed one `sales` of its sales.
    fade: { from: 78, every: 26, churn: 0.004, churnMost: 0.016, sales: 0.1, salesMost: 0.4 },
    // The most weeks since its last release a product counts in a save from before these rules.
    savedAge: 26,
  },
  // A squad's lead hands out work (#3458). While enabled is false nothing here reaches a game.
  squadLeads: {
    enabled: false,
    // How good a lead is: 0 up to level[0], 1 from level[1]. In words: weak under okay, okay under good.
    level: [5, 18], okay: 0.35, good: 0.7,
    // The share of their own work a lead loses for each other member.
    workPerMember: 0.025,
    // A free member waits up to waitWeeks x (1 - how good) squared weeks, and gets the right job with a chance of
    // rightJob[0], up to rightJob[1] more by how good the lead is.
    waitWeeks: 14, rightJob: [0.4, 0.6],
    // A lead gives a senior who coasts a hard problem, and calls them back above until Meaning. Its own switch.
    care: { enabled: false, until: 60 },
    // From this Energy down a good lead gives somebody breathWeeks to catch their breath first.
    tiredEnergy: 40, breathWeeks: 2,
    // The Energy a week each waiting member costs every squad mate at work, and the most it comes to.
    carry: 1, carryMost: 3,
    // Jobs count as covered up to this much short. others: people on research, a refactor or a migration.
    short: 0.05, others: 2,
    // Weeks of waiting before the player hears of it, and how many moves a squad remembers.
    tellWeeks: 4, movesKept: 12,
  },
  // The big questions about money, people and chances always come to the player, less often each. Does nothing unless
  // falling and squadLeads are on too.
  bigQuestions: {
    enabled: false,
    // Weeks a kind of question rests once it was on screen, and how many big ones may wait at a time.
    rests: 104, waiting: 3,
    // Weeks after which a question that needs an answer goes ahead of waiting emergencies.
    turnAfter: 26,
    // Prices are as written up to this income a month from products, over the last `weeks`, and grow with it above that.
    income: 100000, weeks: 13,
    // In place of the values in `attention`. emergencyGap: the fast gap that the one between emergencies comes from.
    attention: { gap: 60, gapFast: 100, watchStretch: 120, botGapWeeks: 7, emergencyGap: 150 },
    // Each point of brand above 100 from an answer gives every live product this share more customers, once.
    brandCustomers: 0.005,
    // SaaSCon: customers for the newest product in percent, `fresh` up to freshWeeks weeks after its launch.
    freshWeeks: 13, booth: { small: { fresh: 5, other: 1 }, big: { fresh: 15, other: 3 } },
    // The chance that the AI Summit's big part goes well, and what each point of the best AI product's score adds.
    summitChance: { none: 0.3, perScore: 0.05 },
    // After a small counter-offer: the chance that they leave within `weeks`, unless their pay reaches `match` times the old.
    counter: { leaves: 0.5, weeks: 13, match: 1.2 },
    // The biggest customer: `share` of the customers of one of the `among` online products that earn the most. The
    // discount costs `months` of what they pay. They leave with a chance of from - perScore x the score, least to most.
    customer: { among: 3, share: 0.15, months: 6, bluff: { from: 1.25, perScore: 0.125, least: 0.1, most: 0.9 } },
  },
  // Hiring for a failing product (#2248) carries a warning when it would leave fewer weeks of cash than this.
  hireWarnWeeks: 26,
  // A choice changes the company (#2248) when a modifier it brings lasts modifierWeeks or more: two years, so that a
  // boost for a year doesn't count. A certain cost over cashShare of the cash in hand asks for a second press too,
  // without being marked as changing the company: a stray press that spends half the cash can end a young one. A
  // question is never small when any choice gains or costs over smallCashShare of that cash: nobody should win or lose
  // that much by not answering.
  decisionSize: { modifierWeeks: 104, cashShare: 0.5, smallCashShare: 0.1 },
  // The filled-in product (#2248): a first one has a fit of starterFit or more, a known pair is offered again from
  // knownFit up, and an untried one comes from the `categories` strongest open categories.
  fillIn: { starterFit: 1.15, knownFit: 1, categories: 3 },
  // Suggested jobs (#2248): `shown` at most. A project is short of people below `crew` for its size, and security
  // is short below `posture`. worth: one more person is worth a word from this many customers or this much hype a
  // week, or with this many percent of a job not covered.
  jobs: { shown: 3, crew: { small: 2, medium: 3, large: 5 }, posture: 60, worth: { customers: 1, hype: 0.1, pct: 1 } },
  // What would help someone worn out (#2262): `shown` options at most, a new job only when it saves `jobSaves` energy
  // a week, and burnout foreseen up to `forecastWeeks` ahead: further out, most people never burn out.
  rest: { shown: 3, jobSaves: 1, forecastWeeks: 8 },
  advisorsEnabled: true,
  advisor: {
    runwayWeeks: [12, 8, 4], burnoutShareUrgent: 1 / 3, debt: [30, 50, 70], busFactorMinHolders: 3, busFactorShare: [0.4, 0.5],
    unusedPolicyWeeks: 26, unusedPolicyWindowWeeks: 26, eraWeeks: 8, oneProductPct: 75, migrationWarnWeeks: 8, unmentoredJuniors: 2,
    cooldownWeeks: 26, pushGapWeeks: 12,
  },
  // How many left rows of the "things need you" list a save keeps, and the longest key one may have.
  needsLeft: { max: 100, keyLength: 80 },
  // When the list first suggests a hire: this many weeks after the first launch, once the cash lasts this many
  // weeks with the cheapest candidate on the payroll. Only the interface reads these.
  firstHire: { afterLaunchWeeks: 8, runwayWeeks: 52 },
  // How many of the office's own decisions a save keeps, newest ones (office-log.js).
  officeLog: { kept: 40 },
  // The latest week the Office and Company menus arrive, and the team size that brings Office before that (menus.js).
  menus: { office: { staff: 3, afterWeek: 26 }, company: { afterWeek: 13 } },
  // The longest key a one-time tip may have.
  tipKeyLength: 80,
  launchbotVersionStep: 5,
  // Apprenticeship Program: skill added to each junior candidate; Blameless Postmortems: xp each engineer gains when an outage clears.
  // refactorXp: what The Big Refactor teaches everyone who worked on it.
  apprenticeSkillBonus: 10, blamelessXp: 20, refactorXp: 40,
  // A GPU shortage multiplies automation's weekly cost while it lasts.
  gpuShortageMult: 1.5,
  // Once the Incentives Program's ladder is climbed, music night comes back every this many awards.
  incentiveMusicEvery: 3,
  // desk_squeeze: weeks to add a promised desk, and the poster's meaning lost when it never comes.
  deskPromiseWeeks: 4, deskPromiseBroken: 3,
  // idleLineWeeks: how many weeks in a row someone with nothing to do talks about it, in Yak and at standups.
  idleLineWeeks: 4,
  // Yak jokes that quote the player's motto. fromWeek: the first week one can come; gapWeeks: the least between two;
  // chance: how likely a week that offers one tells it; goodScore and poorScore: launches with this score or more, or
  // under it; oldWeeks: how old the company is for "all these years".
  motto: { fromWeek: 12, gapWeeks: 52, chance: 0.4, goodScore: 8, poorScore: 5, oldWeeks: 260 },
  chatLogSize: 80, eventGraceWeeks: 10, decisionGapWeeks: 3, reactionMax: 6, chatMemory: 24,
  readMinimumSeconds: 2.5, readSecondsPerWord: 0.25, readFadeSeconds: 0.4,
  // readSeconds in src/pacing.js: a line's hold at 1x, its cap, the reading-speed floor, and the shortening at 2x and 4x.
  readBaseSeconds: 1.8, readSecondsPerChar: 0.06, readMaxSeconds: 7,
  readFloorSeconds: 1, readCharsPerSecond: 15,
  readSpeedFactor2x: 0.75, readSpeedFactor4x: 0.6,
  standupSpeechGap: 0.6, standupSilenceSeconds: 1.3, standupConversationMemory: 12, standupConversationChance: 0.4, standupConversationCast: 3, standupMaxLines: 5, standupMaxTotalLines: 7,
  bubbleMaxOnScreen: 3, bubbleGapSeconds: 6, bubblePersonGapSeconds: 20,
  bubbleStaffPerExtra: 8, // one more ordinary speech bubble at once for each this many staff, up to bubbleMaxOnScreen
  yakMinGapSeconds: 6, yakReadingGapSeconds: 2, yakMaxWaitSeconds: 30, yakPendingLimit: 40, yakMemorySeconds: 120,
  yakMaxWaitGameSeconds: 30, // Queue age at 1x; reading gaps still use active real seconds.
  yakImportantMaxWaitGameSeconds: 60, // Important Yak posts other than incidents expire after this much game time.
  saySituationChance: 0.8, sayExchangeChance: 0.22, saySoloChance: 0.45, asyncStandupPostChance: 0.35, standupMemory: 80, helloMemory: 8, standupPersonMemory: 16, ongoingSituationChance: 0.2, chatSituationChance: 0.7, threadChance: 0.15, chatSoloChance: 0.3,
  rareExchangeShare: 0.34, atChannelChance: 0.03, atChannelWarrantedChance: 0.3, atChannelSighChance: 0.4, atChannelGapWeeks: 40, runningJokesPerRun: 3, jokeGapWeeks: [8, 20], talkMemory: 60, exchangeCooldownWeeks: 52, neighbourTiles: 3,
  funding: {
    bootstrapped: { cash: 110000, scoreMult: 1, brand: 0, seniorCandidates: 0 },
    family: { cash: 150000, scoreMult: 0.99, brand: 0, seniorCandidates: 0 },
    preseed: { cash: 300000, scoreMult: 0.96, brand: 8, seniorCandidates: 2 },
  },
  dilutionScoreMult: 0.8,
  // scoreShare: a start's mean final score (six bots, seeds 1 to 200) as a share of Classic's, for the
  // founding screen. It is the target scoreMult is set from: a start more than 0.03 away needs a new factor.
  eraStarts: {
    preinternet: { cash: 240000, officeStage: 0, desks: 3, scoreMult: 0.67, scoreShare: 0.95, exitMrrMult: 1.3 },
    web2: { cash: 90000, officeStage: 0, desks: 3, scoreMult: 0.56, scoreShare: 0.75, exitMrrMult: 1.2 },
    dotcom: { cash: 140000, officeStage: 0, desks: 4, scoreMult: 0.61, scoreShare: 0.9, exitMrrMult: 1.35 },
    classic: { cash: 0, officeStage: 0, desks: 2, scoreMult: 1, scoreShare: 1, exitMrrMult: 1 },
    chatgbt: { cash: 90000, officeStage: 0, desks: 3, scoreMult: 0.93, scoreShare: 0.7, exitMrrMult: 0.84 },
    agents: { cash: 240000, officeStage: 0, desks: 4, scoreMult: 0.55, scoreShare: 0.4, exitMrrMult: 0.76, incidentGraceWeeks: 260, incidentSeverityCap: 2 },
    consolidation: { cash: 390000, officeStage: 0, desks: 4, scoreMult: 0.54, scoreShare: 0.35, exitMrrMult: 0.68 },
    plateau: { cash: 540000, officeStage: 0, desks: 4, scoreMult: 0.52, scoreShare: 0.3, exitMrrMult: 0.65 },
  },
  // A company with founding.earlyOffices moves sooner (each office's early prices and needs), so more of them would
  // exit; the higher exit bar keeps the share about level. It multiplies the start's exitMrrMult.
  earlyOffices: { exitMrrMult: 1.04 },
  // The first and last week in which the middle Classic company should move into each office. No rule reads this:
  // it is a target for the balance test.
  officeWeeks: { floor: [52, 78], hq: [182, 286] },
  // Takeover scoreShare targets use the same ratio of means, including the inherited career.
  // Derive scoreMult from the target and the mean before the factor. Re-measure after factor, balance or bot changes,
  // including any change to the bot that builds the inherited company.
  takeover: { bot: 'sensible', scoreMult: { chatgbt: 0.53, agents: 0.29 }, scoreShare: { chatgbt: 0.55, agents: 0.3 } },
  founderStrengthBonus: 3, founderIkWeight: 0.4, founderGeneralistWeights: { features: 0.3, polish: 0.15, reliability: 0.2, novelty: 0.1 },
  botBuildersPerProject: 6, botTimeOffStrain: 70, botCancelUnstaffedWeeks: 2, botRehireWeeks: 13, botExpandCushion: 2, botDialCash: 3000000, botAcquireCushion: 4, botAcquireDesks: 3, botMoonshotCushion: 3, botFameBelow: 30, botFameCushion: 6,
  eraAutoEngMult: { classic: 1, chatgbt: 1, agents: 3, consolidation: 3, plateau: 2 },
  unlockGapWeeks: 6,
  lockdownWeek: 62, lockdownWeeks: 10, hybridRemoteShare: 0.4, remoteFirstShare: 0.65, remoteLearningMult: 0.6,
  remoteRentMult: 0.75, remoteExtraCandidates: 1, remoteMeaningGrind: 0.12, remotePatternWeeks: [8, 13],
  callWeekChance: 0.2, callMutedChance: 0.25, callFrozenChance: 0.1, callBadCameraChance: 0.12, callMomentChance: 0.6,
  remoteNoveltyMult: 0.7, remoteFixPenalty: 0.3,
  rivalFromWeek: 104, rivalStartStrength: 20, rivalGrowth: 0.3, rivalStallChance: 0.004, rivalFateAfterWeeks: 30,
  rivalStrengthScale: 3, rivalMergeCustomers: 0.25, petMeaningRecovery: 0.04, petMaxCount: 2,
  // When the rival makes news by taking customers: the least share of them and the fewest people, how many weeks
  // apart, how much more it must take than last time, and how often in a game. closing: the fewest customers its
  // closing sets free that are worth a mention.
  rivalNews: { share: 0.1, people: 100, weeks: 52, more: 0.05, max: 3, closing: 20 },
  // Energy is 100 minus strain. strainWork is what a normal week at work costs before any extra load, and
  // strainRecoverWorking what the same week gives back. Output drops from strainOutputFrom, evenly, by up to
  // strainOutputPenalty at 100.
  strainWork: 2.5, strainUnderstaffed: 2, strainPerCrunch: 25, strainOnCall: 3, strainOnCallWeeks: 8, strainSlack: 1, strainSlackMax: 3,
  strainRecoverWorking: 1.5, strainRecoverRest: 5, strainRecoverAway: 20, noCrunchStrainMult: 0.5, noCrunchOutput: -0.03,
  crunchOutput: 0.15, crunchStrain: 1.5, crunchMeaningDrain: 0.3,
  strainWarn: 60, strainBurnout: 85, strainRecoveredBelow: 55, strainOutputFrom: 30, strainOutputPenalty: 0.3, timeOffWeeks: 2,
  // Someone burnt out from low Energy for `after` weeks in a row is signed off sick for `weeks`.
  sickLeave: { after: 4, weeks: 3 },
  vacationWeeks: 1, vacationFirstAfter: 20, vacationMaxShare: 0.15, vacationPostponeWeeks: 4, vacationMaxPostpones: 2,
  vacationPostponeStrain: 6,
  incentiveEveryWeeks: 8, musicNightDancers: [3, 5], waffleLaunches: 20, waffleLevel: 20, waffleCooldownWeeks: 156, incentiveWinnerMeaning: 6, incentiveEnvy: 1, incentiveOutput: 0.06, incentiveFatigue: 0.01,
  awardProductScore: 8, awardAiScore: 8.5, awardWorkplaceStaff: 10, awardWorkplaceMeaning: 78, awardWorkplaceStreak: 2, awardTrustedIncidents: 0, awardAiHype: 15, awardWorkplacePride: 1, awardTrustedBrand: 2,
  recordEngPointsPerFeature: 8, recordDesignPointsPerFeature: 120, recordPointsPerPr: 30, recordTicketHours: 2, recordCustomersPerDeal: 25,
  // Deal events: weeks of sales grouped into one report per product. A week is the weekly beat when its total
  // tops dealBeatPace x the company's own average over the last dealBeatWeeks weeks and reaches dealBeatFloor
  // (new MRR, or box revenue for boxed sales); other weeks get a quiet line; a product's first deal always shows.
  dealGroupWeeks: 1, dealBeatPace: 1.1, dealBeatWeeks: 26, dealBeatFloor: 250,
  // Squads: how many, how big, and the headcount that unlocks them without the Office Floor.
  squadMax: 6, squadMaxMembers: 8, squadUnlockStaff: 8,
  // After a launch the benched part of a squad waits this long for a new posting; cohesion fills over
  // squadCohesionWeeks of working together and is worth up to squadCohesionOutput extra output.
  squadBenchWeeks: 2, squadCohesionWeeks: 12, squadCohesionOutput: 0.1, squadIdleWeeks: 2,
  // Office items: the most all items together move one effect, and what a second copy's level effect counts for.
  itemBonusCap: 0.5, itemSecondCopy: 0.5,
  hqDeskCap: 30, expansionDeskStep: 5, topPayAttrition: 0.6, upkeepAttrition: 0.85, upkeepMeaningRecovery: 0.15,
  agentSpendFloor: 3000, agentAuditWeeks: 8, agentInvoiceWeeks: 20, agentAuditRogueRelief: 0.3, agentCapLevel: 0.5,
  rivalMergeBase: 150000, rivalMergePerStrength: 60000,
  beatAgentBillAfter: 45, beatMegaroundAfter: 95, beatFloorNextDoorAfter: 130,
  productNameMax: 20,
  // Yak reply prompts: at most chatPromptsOpen open, a new one at least chatPromptGapWeeks after the last,
  // each open for chatPromptExpiryWeeks, and answered ones kept chatPromptsKept weeks for the thread view.
  // The founders' quick posts in Yak: a shared cooldown, a repeat window that makes the same post fall flat,
  // and the small effects of each post when it lands or backfires.
  postsEnabled: true,
  posts: {
    cooldownWeeks: 2, repeatWeeks: 8, newsWeeks: 2, replyWeeks: 2, lowMorale: 30, pizzaPerHead: 25,
    pepTalk: 2, meme: 2, pizza: 3, pizzaEnergy: 10, news: 3, backfire: 1, scare: 2, memeBackfire: 3, blame: 1, fixHealth: 3,
  },
  // The boombox: its price, and the recovery bonus for desks within radius while it plays. While it plays, at
  // most one taste remark per tasteGapWeeks (tasteChance a week once the gap has passed), and a swapChance a
  // week that someone changes the station to theirs.
  boombox: { enabled: true, cost: 350, radius: 3, meaning: 0.05, tasteGapWeeks: 6, tasteChance: 0.5, argueChance: 0.35, swapChance: 0.012 },
  // What people leave behind: the weeks a thing stays on the desk, how many weeks counts as only just started, how
  // many let go in one week get one line together, and how many other lines come before the same one again.
  leftBehind: { enabled: true, weeks: 26, shortWeeks: 12, several: 3, lineMemory: 8 },
  // The office fridge: its price, and its change to the extra strain of Crunch Mode (crunchStrain), as a fraction.
  fridge: { price: 1200, crunchStrain: -1 / 3 },
  // The calmer pace of the whole game: the office does the chores and the player gets the choices that matter.
  pace: {
    enabled: false,
    // Which rolled questions reach the player: those whose best and worst answer are `stakes` or more apart by
    // sensibleValue, and those with a founder's call. `attention` replaces those values of B.attention
    // and adds smallTurn: the seconds of play after the last small question until the next one goes ahead of the
    // others. Bots stand in botSmallTurnWeeks for it.
    stakes: 3,
    attention: { gap: 105, botGapWeeks: 13, smallTurn: 900, botSmallTurnWeeks: 112 },
    // The weeks that move a waiting question up the line (askRank). draw and dated: since the last new everyday question
    // opened, for new ones and new dated ones. must and long: how long a new one that needs an answer has waited, in two
    // steps, known: the same for a known one. renewal: for the suggestion to renew. A question that lapses goes after
    // `lapse` weeks. spread: how far apart a draw per question puts the new everyday ones.
    turns: { draw: 52, dated: 26, must: 26, long: 52, known: [52, 78], renewal: 13, lapse: 26, spread: 0.02 },
    // What customers pay, as a share of the category's price, and what replaces a start's exitMrrMult, healthRecovery
    // and B.y2k.onCallQuarter.
    prices: 0.82, exitMrrMult: { classic: 0.98, chatgbt: 0.81, agents: 0.78, consolidation: 0.72 }, healthRecovery: 3, onCallQuarter: 3,
    // The office's chores: at most awayShare of the company is away at once when it sends home the tired and then
    // those under lowMeaning Meaning. The warning about short maintenance stays until it has been solved for
    // solvedWeeks. Weak products too small for a row of their own set it off once there are weakCount of them and
    // they are weakShare of all products. Under speaksUpBelow Meaning a founder can run out (founder_burnout) and
    // somebody asks in Yak what the work is for (coasting_check): above lowMeaning, or they'd be home before they could.
    // Switching Crunch Mode gets at most one line in Yak in crunchNoteWeeks.
    chores: { awayShare: 0.25, lowMeaning: 45, speaksUpBelow: 48, solvedWeeks: 8, weakCount: 3, weakShare: 0.2, crunchNoteWeeks: 13 },
    // What a product and each customer need in maintenance is multiplied by these. Covered maintenance takes
    // `keepsFresh` off how fast products age.
    upkeep: { product: 1, customer: 1, keepsFresh: 0.5 },
    // Renewals. The office suggests one once a product has lost offerLost freshness since its last release, among those
    // that lost listLost, at the earliest gapWeeks after the last one came out or was turned down. One suggestion names
    // `round` products at most. gainWeeks: how far ahead the figure on the card looks.
    // The second launch: for launchWeeks, fading, it multiplies the product's appeal by up to 1 + launchPull and the
    // rate people join by up to 1 + launchJoin. It is full from a score of launchScore[1] and gone at launchScore[0],
    // and gone for a product that holds launchShare of its market.
    // The score: work at `sound` of the standard keeps it, and every renewal adds `fresh`. One that would lose askDrop
    // or more gets extraWeeks more work, until each quality has `enough` of the work, and asks if that didn't help.
    // warnFrom: the share of the work done from which a lower score shows.
    renewal: {
      offerLost: 4, listLost: 2, gapWeeks: 78, round: 3, gainWeeks: 104,
      launchWeeks: 52, launchPull: 1, launchJoin: 2, launchScore: [4, 8], launchShare: 1 / 3,
      sound: 0.9, fresh: 0.3, askDrop: 0.3, extraWeeks: 8, enough: 0.085, warnFrom: 0.5,
    },
  },
  // Pacing on the wall clock (#1639): one switch per part. false plays the game without that part.
  pacing: {
    askQueue: true, askExpiry: true, askRates: true, letterMail: true, quietEvents: true,
    shownExpiry: true, droughtRule: true, smallDecisions: true, firstTest: true,
  },
  // The first user test under B.pacing.firstTest: the share of the project's work that fixing the problem adds and
  // skipping the test saves, and the points a fixed problem adds to every review. Once the work is done, the launch
  // waits holdWeeks at most for a question that has not opened yet, and goes ahead at once under a cash warning.
  firstTest: { fixWork: 0.1, skipWork: 0.1, reviewBonus: 1, holdWeeks: 3 },
  // The attention clock, in real seconds: `gap` is the least running play between two asks (`gapFast` above
  // 1x speed), `launchGap` the least between two launch cards (`launchGapFast` above 1x), `quiet` the hush
  // after a modal or beat, `expiry` how long a low-priority ask waits before it resolves to its default, and at
  // most one staged moment per `momentWindow` holds the clock for `momentCap`; every `watchWindow` holds a
  // stretch of `watchStretch` with no ask and no beat, just watching the office; `yakGap` is the least
  // time between two quiet Yak lines. Bot runs have no clock, so they stand in botGapWeeks
  // for the gap (about 90 s at 1x) and botExpiryWeeks for the expiry. A candidate not presented within
  // staleWeeks no longer fits and is dropped. At most queueCap non-emergency asks wait; a new one past that
  // sends the least pressing, oldest one to its default at once. Under B.pacing.shownExpiry a Yak prompt or
  // letter on screen closes after openExpiry seconds of running play (expireOpen).
  // Under B.pacing.droughtRule, `drought` seconds of running play with no ask presented raise a card the next
  // week an event can come up; bots stand in botDroughtWeeks for it (240 s at 8 s a week). An emergency that follows
  // another waits emergencyGapShare of the fast gap after the first was presented. A card from the attack last
  // presented, or a rush card, opens followUpGap seconds of running play after the last card closes. After a
  // panel the player opened closes, an ask waits panelBreath real seconds of running play, an emergency
  // panelBreathEmergency. While a finished first launch waits for its question, that question needs only
  // launchBreath after a panel or a card. Above 1x a question that never expires may open after the 1x gap, and
  // the next everyday ask then waits longer by the time it came early, bigWaitCap seconds of running play at most.
  attention: {
    gap: 90, gapFast: 150, launchGap: 90, launchGapFast: 150, quiet: 45, expiry: 180, momentWindow: 300, momentCap: 25, watchWindow: 600, watchStretch: 180, yakGap: 20,
    botGapWeeks: 11, botExpiryWeeks: 22, staleWeeks: 52, queueCap: 3, openExpiry: 120,
    drought: 240, botDroughtWeeks: 30, emergencyGapShare: 0.5, followUpGap: 5,
    panelBreath: 5, panelBreathEmergency: 3, launchBreath: 1, bigWaitCap: 150,
  },
  // Under B.pacing.askRates the game shows about 0.4 asks per running minute at 1x in all. The staff-prompt
  // roll is cut. Random events still roll at randomEventChance; cardChance is the share that becomes a card,
  // and the rest play out quietly, so what happens to the company is unchanged. An event with stakes (a
  // choice worth more than stakesValue either way by sensibleValue) is stakesCardMult times as likely to
  // become a card. scriptedChance: the weekly chance a ready scripted event comes, set to how often the
  // random pool brings it once ready, so moving it out of the pool keeps how often it happens.
  // A random event that plays out quietly takes the careful player's best choice unless that choice is
  // structural (src/sim/value.js), which includes a modifier over structuralWeeks, a cash swing over
  // structuralCashShare of the cash in hand, and any spend while the runway is at needsYou.runwayWeeks or
  // fewer. It takes the best of the others (carefulChoice in events.js).
  // firstAskRetryWeeks: a question the player should get once (`firstAsk`) that went away unseen may come
  // again after this many weeks.
  askRates: { firstAskRetryWeeks: 26, chatPromptChance: 0.0029, cardChance: 0.006, stakesCardMult: 3, stakesValue: 1, scriptedChance: { acquisition_offer: 0.012 },
    structuralWeeks: 13, structuralCashShare: 0.1 },
  // The inbox: one ambient roll and one actionable roll a week, at most actionOpen mails with an open choice,
  // each open for expiryWeeks; at most kept mails in all, oldest settled first. A reply-all storm grows for
  // up to replyAllWeeks. botLateWeeks is how long the late-answering bot leaves mail. The rest are the
  // actionable templates' effect sizes.
  // letterChance: the weekly roll for an outside letter under B.pacing.letterMail, in place of actionChance.
  mail: {
    enabled: true, letterChance: 0.016, botLateWeeks: 4, fromWeek: 4, ambientChance: 0.35, actionChance: 0.12, actionOpen: 2, expiryWeeks: 8, kept: 40, templateCooldown: 12,
    replyAllChance: 0.02, replyAllCooldown: 26, replyAllWeeks: 3, replyAllOutput: -0.02,
    pitchKnowledge: 2, pitchStrain: 3, refund: 1500, refundBrand: 1, fixOutput: -0.03, fixHealth: 6, complaintIgnoredBrand: -1,
    poachTellMeaning: 4, poachRaisePct: 8, poachRaiseMeaning: 2, poachIgnoredStrain: 3, partnerHype: 8, partnerOutput: -0.04,
  },
  // AI video interviews (#670), a policy from the Agents era: the hire fee times feeMult, the pool refreshing
  // every refreshWeeks with extraCandidates more, skills rolled spread points wider, a gamerChance that a
  // candidate's own AI took the interview (skills listed polish points high, the truth out revealWeeks after
  // hire), brandPerHire, a one-off team meaning hit when it is switched on, the chance a hire is staged
  // (the first always is), and the weekly chance two AIs interview each other.
  aiInterviews: {
    enabled: true, feeMult: 0.5, refreshWeeks: 2, extraCandidates: 1, spread: 15, gamerChance: 0.2, polish: 20, revealWeeks: 4,
    brandPerHire: -0.5, calibrateMeaning: -2, stageChance: 0.15, loopChance: 0.02, chatterChance: 0.08,
    // Spot the AI: the watched candidate is an AI this often; an AI shows a third tell and a decoy this often.
    watchAiChance: 0.5, thirdTellChance: 0.3, aiDecoyChance: 0.5,
    catchBrand: 2, catchMeaning: 1, wrongRejectBrand: -1,
    // A hired AI walks out with its credentials this many weeks later, costing brand and the smaller of
    // exposeCash or exposeCashShare of cash in hand.
    exposeWeeks: [8, 12], exposeCash: 20000, exposeCashShare: 0.25, exposeBrand: -1,
  },
  chatPromptsEnabled: true, chatPromptsOpen: 1, chatPromptGapWeeks: 1, chatPromptExpiryWeeks: 3, chatPromptsKept: 4, chatPromptChance: 0.6, chatPromptFromWeek: 6,
  // yearCap: most times one template opens in 52 weeks (yearCaps per template, for the ones whose trigger
  // is true most of a game); samePosterWeeks: before a template asks the same person again.
  prompts: {
    yearCap: 3, yearCaps: { desk_squeeze: 1, newhire_lost: 1, junior_pr: 1, agent_prs: 1 }, samePosterWeeks: 26,
    strainAt: 40, lateWeeks: 12, newHireWeeks: 3, supportShortfall: 0.2, lateProgress: 0.6, agentLevel: 0.3,
    restStrain: 20, pushStrain: 3, pushOutput: 0.02, launchHype: 4, cakeCost: 300, subtweetBackfire: 0.25,
    crunchOutput: 0.04, reviewDebt: 3, mergeDebt: 4, lunchCost: 40, teamLunchCost: 400,
  },
  // Nods to the valley: the incubator house, The Box, oat milk, the kielbasa app, tabs or spaces, the Squish Score.
  svNods: {
    incubatorFrom: 8, incubatorUntil: 60, incubatorCash: 12000, incubatorCut: 0.1, incubatorCounterCut: 0.05, incubatorCounterChance: 0.5,
    incubatorPodcastWeeks: 52, incubatorSignWeeks: 52,
    boxCost: 40000, boxHype: 12, boxDebt: 4, boxCubeWeeks: 26, boxRecallWeeks: 30, boxMockChance: 0.55,
    oatOpsLevel: 0.25, oatStaff: 8, oatWindowWeeks: 26, oatFee: 3000, oatStamina: 0.1, oatWeeks: 26,
    kielbasaStaff: 5, kielbasaHype: 15, kielbasaFadeWeeks: 6, kielbasaSale: 25000,
  },
  // The office classics: banner, cover sheets, stapler, consultants, printer and the Saturday ask.
  nods: {
    bannerStaff: 12, bannerOutput: 0.02, bannerDrain: 0.05, bannerWeeks: 26, bannerStays: 104, bannerIronyMiss: 0.2, bannerReturnFee: 300,
    coverStaff: 8, coverOutput: -0.02, coverWeeks: 26, coverIk: 3,
    staplerTenureWeeks: 104, staplerLoss: 25, staplerBack: 10, staplerBackWeeks: 13, staplerKeep: 5, staplerSaving: 200,
    consultantStaff: 15, consultantFee: 60000, consultantCuts: 2, consultantNewHireWeeks: 13, consultantMinEligible: 3,
    consultantOutput: 0.05, consultantWeeks: 26, consultantMeaning: -4, layoffGapWeeks: 52,
    printerCost: 2500, printerMeaning: 6, printerWreckWeeks: 4, printerRepair: 300, printLessOutput: -0.01, printLessWeeks: 13,
    // The printer jams once, on a week this many weeks after the company first reaches the Office Floor.
    printerFromWeeks: 8, printerToWeeks: 48,
    saturdayStaff: 10, saturdayOutput: 0.08, saturdayWeeks: 2, saturdayStrain: 10, saturdayMeaning: -3, saturdayNoTeam: 2, saturdayNoSubject: -3,
  },
  // Staff names: the share of draws from the international tier, the share of the US mix that is South
  // Asian, and how often a last name comes from the same tier as the first name.
  intlNameShare: 0.28, southAsianNameShare: 0.18, nameTierMatch: 0.7,
  fameDecay: 0.3, fameChurnRelief: 0.25, fameHireRelief: 0.4,
  moonshotAfterConsolidation: 100, moonshotRevenueShare: 0.25, moonshotMinWeekly: 50000, moonshotCheckinWeeks: 26, moonshotCheckins: 4,
  moonshotProduct: { stats: { features: 200, polish: 180, reliability: 160, novelty: 120 }, score: 8.6, hype: 60, novelty: 10, health: 90 },
  moonshotMinMrr: 20000, foundationPurpose: { people: 8, trust: 5 },
  moonshotSuccess: 0.5, moonshotCustomers: 0.15, moonshotStopFame: 3, moonshotFailFame: 8, moonshotFailBrand: 2, moonshotWinFame: 20, moonshotWinBrand: 8,
  lastBetWeek: 900, lastBetCashShare: 0.3, lastBetSuccess: 0.45, lastBetWinFame: 30, lastBetLoseFame: 10, lastBetWinBrand: 10, lastBetLoseBrand: 5,
  foundationCashShare: 0.25, foundationFame: 15, foundationMeaning: 5, keysSeniorMeaning: 8,
  officePropsMax: 6,
  forSaleWeek: 30, forSaleWeeks: 13, forSalePerRound: 3, forSaleMinArr: 600000, forSaleArrShare: [0.03, 0.12],
  forSalePriceMult: [6, 10], forSaleConsolidationDiscount: 0.8, acquiredScore: [6, 7.8], acquiredBrand: 1,
  epilogueOutcomeLines: 2, epilogueLines: 7,
  alumniKept: 40, aiSummitWeek: 20, summitCost: { small: 20000, big: 80000 }, summitEraMult: [1, 1, 1.5, 2, 2.5], summitPauseAfter: 2,
  moveOnPerYear: 0.025, moveOnTenureWeeks: 156, moveOnMinStaff: 5,
  attritionPerYear: 0.025, attritionAfterWeeks: 26, attritionMinStaff: 5, attritionMeaningBelow: 60, attritionMeaningSpan: 20,
  attritionUnhappy: 2, attritionUnderpaidBelow: 0.95, attritionUnderpaid: 1.8, attritionRival: 1.4, attritionPerkRelief: 1.5,
  attritionPerkFloor: 0.35, attritionGoodPolicy: 0.8, referralMeaning: 70, candidateListMax: 8, hearingFromWeek: 416,
  purposeStart: { craft: 55, people: 55, trust: 55, growth: 40 }, missionAfterWeeks: 8, purposeTestsKept: 12,
  purposeMeaning: 0.3, purposeRetention: 0.4, purposeAppeal: 0.3, purposeHiring: 6,
  plateauPolishAppeal: 1.5, plateauBrandAppeal: 0.5,
  eraJitterWeeks: 13, chatgbtAutomationCap: 0.5, chatgbtAutomationFns: ['support', 'marketing'], noModelTrust: 0.85,
  eraCompetition: { classic: 1, chatgbt: 1.12, agents: 1.25, consolidation: 1.4, plateau: 1.45 }, consolidationVendorEveryWeeks: 13, consolidationDeprecateChance: 0.8,
  // How often an acquisition offer comes up among random events: the main dial for how often good play exits.
  acquisitionOfferWeight: 4.5, acquisitionOfferOpenWeeks: 26, consolidationOfferMult: 0.95,
  ipoMrr: 2850000, ipoBrand: 60, acquisitionOfferMrr: 2550000, acquisitionOfferBrand: 50,
};
