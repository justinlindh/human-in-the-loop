# Sim Contract

The interface between the simulation and everything that reads it. Only the lead edits this file; propose changes by message.

### Sim API

```js
// src/sim/index.js public surface
createGame({ seed, companyName }) -> State
tick(state) -> SimEvent[]              // advances one week, mutates state; returns [] if gameOver or pendingDecision
dispatch(state, action) -> { ok, reason?, events: SimEvent[], ...extra }   // immediate, works while paused
                                   // extra: startProject returns projectId; buyItem returns id
dateOf(week) -> { year, yearIndex, week, quarter }
productAppeal(state, product) -> number
oversightRequired(state) -> hours; oversightProvided(state) -> hours
checkingCost(state) -> dollars a week   // what the checking of the agents adds to their cost (#3087): below zero when good checkers save money, exactly 0 with no automation. Already part of weeklyCosts(state).automation, so never add it again
securityPosture(state) -> 0..100
scoreRun(state) -> { score, valuation, breakdown }
loadGame(storage) -> { ok, state?, reason?, notice? }   // notice: a message to toast after a successful load (src/save/save.js)
// A save the current build can't run returns { ok:false, stale:true, version, reason:'Save is from an older build'|'Save is from a newer build' }; ui offers Start fresh instead of failing.
exportSave(storage, id) -> string   // the raw save text, for keeping a stale save; saveMeta carries `version`
importSave(storage, text, { replaceId? }) -> { ok, id?, meta?, reason?, full?, stale?, version? }   // validates text as loadGame does and stores it in a free slot; with every slot taken it returns { ok:false, full:true } and writes nothing unless replaceId names the slot to overwrite; never changes the index's `last` slot; success carries the slot's saveMeta as `meta`, a version refusal carries `stale` and `version` as loadGame's does. ui reaches it through controls.importSave(text, opts) in main.js
FUNCTIONS = ['engineering','support','sales','marketing','qa','ops']
SAVE_VERSION   // the current number lives in src/sim/state.js; a save with a different version is refused, so renames migrate in normalize() on load without a bump
```

### State shape (JSON-serializable; all numbers finite)

```js
State = {
  version, seed, rng: { s }, companyName, week, nextId,
  cash, brand /*0..100*/, institutionalKnowledge /*0..100*/, comprehensionDebt /*0..100*/,
  officeStage /*0|1|2*/,
  staff: Staff[], candidates: Staff[], candidatesWeek,
  projects: Project[], products: Product[],
  automation: { [fn]: { level /*0..1*/, model /*model id*/ } },
  policies: { [policyId]: true },
  campaigns: [{ id, channel, audience, name, strength, productId, projectId, weeksLeft }],   // audience, name, strength: see "Who a product is for"
  security: { auditBoost /*0..100 decaying*/, tooling /*bool*/ },
  ops: { supportShortfall /*0..1*/, maintenanceShortfall /*0..1*/, maintenanceCapacity, oversightRequired, oversightProvided },
  market: {
    categories: { [catId]: { incumbentStrength, clones } },
    trend /*trend id*/, trendWeeksLeft, unlockedCategories: [ids], unlockedAngles: [ids],
  },
  models: { [modelId]: { version, capability, costMult, available, deprecated } },
  items: [{ id, itemId, level /*1..3*/ }],     // office shop items; array index is the slot; max slots per stage in OFFICE_STAGES[stage].itemSlots
  research: { done: [researchIds] },
  modifiers: [{ id, key, value, label, untilWeek, source }],   // temporary effects from decisions; key names a sim bonus (e.g. 'output', 'meaningRecovery')
  scheduled: [{ id, week, kind /*'effects'|'event'*/, payload }],   // delayed consequences and follow-up events; UI does not reveal payloads (committed cash shows through needsSignals.committed)
  discoveredCombos: { ['cat:angle']: fitNumber },
  outage: null | { productId, kind, severity, weeks, unrecoverable, responderIds, etaWeeks, cost, cause, misread },   // see Incidents (#830) and NOC (#342)
  incidentLog: [{ week, kind, productId, caught, severity }],   // last 30
  chatLog: [ChatEvent],   // the most recent chat events (same shape as the chat SimEvent), last 80, so the feed survives save and load
  lowCashWeeks,
  debtFlow: { work, automation, products, lowKnowledge, seniors, reviews, maintenance, oneOff, net },   // last week's comprehensionDebt change by source, signed (inflow +, paydown -), each the source's raw amount before the 0..100 clamp; oneOff sums departures, choices and the Big Refactor; net is the actual change after the clamp (so at debt 0, sources can read 'work +1, seniors -3' while net is 0, and ui can say the paydown is holding debt at zero); all zero at createGame and in old saves
  pendingDecision: null | { eventId, title, text, subjectId, size, choices: [{ label, hint, available, reason, agree }], vars },   // size, agree: see "Sizes, causes and suggested jobs (#2248)"   // available false: requirement unmet, reason says why   // vars: placeholder values fixed when raised; UI may ignore
  flags: {},
  stats: { hires, juniorsHired, resignations, incidents, caught, breaches, launches, awards, peakMrr },
  history: [{ week, cash, mrr, customers, brand, debt, ik, juniors, mids, seniors, avgMeaning, incidents }],
  gameOver: null | { won, reason /*'ipo'|'acquired'|'leader'|'runway'|'collapse'|'timeout'*/, score, epilogue: [strings] },
}

Staff = {
  id, name, role /*engineer|designer|marketer|support|security|sales*/,
  seniority /*junior|mid|senior*/, level /*1..20*/, xp,
  skills: { features, polish, reliability, novelty } /*1..100*/,
  meaning /*0..100*/, traits: [traitIds],
  assignment: { type, targetId /*or null*/ },
  // type: project|maintenance|oversight|hardProblem|support|sales|security|marketing|idle|sabbatical
  menteeId /*staff id of the junior they mentor beside their job, or null (#2572)*/,
  mood /*ok|coasting|burnout|away*/, burnoutWeeks, sabbaticalWeeksLeft,
  salary, hiredWeek, founder /*bool*/,
  trainedWeek /*week they last started a training program, or null if never*/,
  training /*null | { program, focus, startWeek, landsWeek }: the training they are on (#2252)*/,
  path /*career path id or null*/, pathPending /*bool: promoted to senior, path not chosen yet*/, legend /*bool*/,
  record: { mentorWeeks, catches, hardProblemWeeks },   // counters for earned traits
  appearance: { skin /*0..5*/, hair /*0..7*/, hairColor /*hex*/, shirt /*hex*/, pants /*hex*/, accessory /*none|glasses|headphones|beanie|cap*/, build /*0..2*/ },
  voice: { set /*'fem'|'masc'*/, variant /*0..n-1 within the set*/, pitch /*-1..1 per-person offset*/ },   // chosen with the first name so name and voice agree; staff text refers to people by name or they/them
}

Project = {
  id, kind /*new|update|migration|refactor|craft|research*/, name, category, angle, model, size /*small|medium|large*/, researchId /*research kind only, else null*/,
  pointsNeeded, progress, stats: { features, polish, reliability, novelty }, productId /*or null*/, startedWeek, bankedHype,
  agentEffort,   // effort points engineering automation has put in so far, counted in progress like people's effort; 0 at start
  userTest,      // null, or { problem, fixed } on the first product (see "The first user test")
  audience, audienceCost,   // 'everybody' | 'fans' | 'companies' | null, and the agreed price of its launch campaign or null (see "Who a product is for")
}

Product = {
  id, name, category, angle, model, modelVersion, version /*1,2,...*/, size,
  stats: { features, polish, reliability, novelty }, score /*0..10*/,
  reviewBase,    // noise-free review base (1..10) of the last version shipped; an update moves score by the change in it; a save without it, and an acquired product, start it at score. With `B.falling.enabled` on, a score kept from falling keeps the base it was earned with
  reviews: [{ outlet, score, quote }],
  customers, mrr, hype /*0..100*/, novelty /*0..10*/, health /*0..100*/, baseHealth, uptime /*0..1*/,
  launchedWeek, copyAtWeek, copied, wrapperHit, ownerId /*or null, see "Product owners"*/, migrationDueWeek /*or null*/, killed,
  causeOrder,    // [key], saved; the last order of productCauses, set by tick for products that have causes, so they don't swap places every week; [] when a save lacks it
  releaseFreshness,   // saved; the novelty at its last release (launch or update), or null in a save without it; null shows no age cause until the next release; an acquired product starts it at its novelty
  userTest,      // null, or { problem, fixed }, copied from its project at launch (see "The first user test")
  scoreReason,   // saved; why the last version shipped scored what it did (see "Why a launch scored what it did"); null for an acquired product, and in a save without it until the next release
  scoreParts,    // saved; what that score was made of, kept so the next update can be compared with it. sim's own: UI and render never read it. With `B.falling.enabled` on, a score kept from falling keeps the parts of the version that earned it
  release,       // saved; its last launch or update as it was on the day (see "What a launch and an update show"); null for an acquired product
  launchNote,    // boolean, saved; true from a launch or update without a card until the player dismisses its note (see "Which launches get a card"); false in a save without it
  audience, audienceFit,   // saved; who it is for and how well it fits them (see "Who a product is for"); both null in a save without them
}
```

### SimEvent shapes

```js
{ type: 'bubble', staffId, text, tone }   // tone: features|polish|reliability|novelty|good|bad
{ type: 'toast', text, tone, trendId, topic, subjectId, short }    // short: on a toast with a topic, the bubble text, at most 32 characters ("Trend: AI agents", "75% done"); absent otherwise; tone: info|good|warn|bad; trendId: set when the toast announces a market trend, else absent; topic: set on status news only, one of 'progress'|'timeoff'|'back'|'mood'|'trend'|'blocked'|'reward'|'pet'|'rival'|'replyall'|'shared' (ui may show it ambiently; 'replyall' marks the start of a reply-all storm while `B.pacing.letterMail` is on; 'shared' is somebody learning at the water cooler; minor incidents reach the ambient layer from the `incident` event with severity below 3, not from a toast); subjectId: the staff or product id the news is about, or null. Money, staff changes, goals and player-caused feedback carry no topic and always stay toasts
{ type: 'chat', id, week, channel, from, fromId, text, replyTo, reactions, mailId? }   // mailId: a mail this post points at (#17)
                                          // channel: general|incidents|wins|random|standup; from: staff name or a bot handle like '@pagerbot'
                                          // fromId: staff id or null for bots; replyTo: chat id or null; reactions: { [emoji]: count }
                                          // priority: optional, set by main.js's Yak pacer (not the sim) on a reply it shows early because it answers an earlier post; ui counts it as new at the Important level
                                          // important: optional true promotes a post that wouldn't otherwise count as important (a bot post that matters, a running joke, big news);
                                          // at Yak's "Important only" level every message is still logged, and only important ones (incidents, wins, or flagged) raise unread counts; a bot post counts only when flagged
                                          // image: optional { id, alt } on posts that carry a picture (a meme); id is a meme image id from src/data/memes.js, and ui maps it to its files;
                                          // alt is the picture's short caption and equals text, so readers of text alone still get a sensible line; ui shows text when the image is missing
{ type: 'launch', productId, boxed, orderPending, prevScore, scoreReason, card, prevAudienceFit }   // boxed and orderPending: see "Boxed economy (#2066)"; card: see "Which launches get a card"; prevAudienceFit: see "Who a product is for"
                                          // emitted for a first launch and for each shipped update. prevScore: the product's score before an update, null on a first launch;
                                          // scoreReason: why it scored what it did, never null (see "Why a launch scored what it did").
                                          // sim's update toast reads "<name> v<n> shipped. Reviews average <score>, down from <prevScore>. <scoreReason.text>." on a drop (tone 'warn' for a drop of 0.5 or more, 'info' for a smaller one),
                                          // and "<name> v<n> shipped. Reviews average <score>. <scoreReason.text>." otherwise (tone 'good'); ui reads both fields, never parses the toast
{ type: 'deal', productId, customer, customers, mrr, week, sellerId, first, notable }
                                          // the sales team won customers on a product this week. customer: a parody company name; customers: how many;
                                          // mrr: monthly revenue they add; sellerId: the salesperson with the largest share of the sales boost;
                                          // first: the product's first deal; notable: first, or mrr at least B.dealNotableMrr. Organic growth emits nothing
{ type: 'deal', productId, units, revenue, week, boxed: true, first, notable }
                                          // boxed-software sales (pre-internet): units sold and net receipts this week; notable: only in the product's first sales week
{ type: 'incident', kind, productId, caught, severity, misread }   // misread: true when the NOC's agents read the alert as routine (NOC, #342)
{ type: 'resign', staffId, name, fired, reason }    // fired: true when the player fired them; reason: 'fired'|'burnout'|'moved_on'|'poached'|'retired'|'exposed' (older saves may omit it; treat missing as 'burnout' when fired is false)
{ type: 'hire', staffId }
{ type: 'decision' }
{ type: 'decisionResolved', eventId, choice, subjectId }   // emitted by resolveDecision: the event id, the chosen choice index, and the subject (or null). Render and ui react to the choice; never infer it from effects
{ type: 'officeUpgrade', stage }
{ type: 'celebrate', staffId, cause }     // staffId may be null for company-wide; cause: a short caption of what the company is celebrating
                                          // ('Product 5 launched', 'Product of the Year: Product 5'), set when staffId is null, absent otherwise
{ type: 'award', text }
{ type: 'gameOver' }
{ type: 'standup', mode, lines: [{ staffId, text }] }   // mode: 'daily' (in person) | 'async' (lines also emitted as #standup chat)
```

### Actions (`dispatch` payloads)

```js
{ type: 'hire', candidateId }
{ type: 'fire', staffId }
{ type: 'assign', staffId, assignment: { type, targetId } }
{ type: 'train', staffId, program /*workshop|conference|course*/, focus /*skill name, workshop only*/ }
{ type: 'choosePath', staffId, pathId }   // a path from careerPaths(state, role); refuses one the era doesn't know with 'Nobody does that job yet'
{ type: 'buyItem', itemId }
{ type: 'upgradeItem', id }
{ type: 'sellItem', id }
{ type: 'startProject', kind: 'new', name, category, angle, model, size, audience }   // name: trimmed, 1 to 20 characters; audience: see "Who a product is for"
{ type: 'startProject', kind: 'update'|'migration', productId }
{ type: 'startProject', kind: 'refactor'|'craft' }
{ type: 'startProject', kind: 'research', researchId }
{ type: 'setAutomation', fn, level, model }
{ type: 'setPolicy', id, on }
{ type: 'runCampaign', channel, productId, projectId }   // exactly one of productId / projectId; with "Who a product is for" on, only the three big campaigns, for a product
{ type: 'dismissLaunchNote', productId }   // see "Which launches get a card"
{ type: 'killProduct', productId }
{ type: 'upgradeOffice' }
{ type: 'buyAudit' }
{ type: 'setTooling', on }
{ type: 'callConsultants' }
{ type: 'resolveDecision', choice }
{ type: 'ipo' }
```


---

## v2 changes (Structure v2: eras, unlocks, founding, placement)

These supersede the matching parts above. Where v2 and v1 disagree, v2 wins.

### createGame
```js
createGame({ seed, companyName, logoColor, tagline, founders /* [archetypeId, archetypeId] */, funding /* 'bootstrapped'|'family'|'preseed' */ })
// every option is optional; defaults: founders ['engineer', 'designer'], funding 'bootstrapped'
```
The run starts at week 0 = January 2019 (dateOf(0).year === 2019).

### State additions and changes
```js
era: { id /* 'classic'|'chatgbt'|'agents'|'consolidation'|'plateau' */, since /* week */ },
eraSchedule: { chatgbt, agents, consolidation, plateau },          // arrival weeks for this run (jittered)
unlocks: { [key]: week },                                  // keys: 'marketing','ops','research','models','automation','paths','standups','squads','office','company', 'policy.<id>'
goals: { [goalId]: { done /*bool*/, week /* or null */ } },
// Count goals in src/data/goals.js also define progress(state, h) -> { n, of }, with n capped at of and never rounded up
// to of before done. h = goalHelpers(state), exported from src/sim/index.js. ui reads these for progress bars and never recomputes them.
founding: { founders: [archetypeIds], funding, logoColor, tagline },
office: {
  stage /* 0|1|2, mirrors officeStage */,
  placed: [{ id, itemId, level /*1..3*/, x, y, rot /*0..3*/ }],   // tile coordinates on the stage grid
},
// REMOVED: items[] (the fixed-slot shop list); shop items are now entries in office.placed.
// gameOver.reason gains 'retired' (won: true, with retiredVia: 'ipo'|'acquired'|'ambition', the last one in "What the company is for") and 'anniversary' (won: true; set at the end of week 1039, so state.week reads 1040); 'timeout' is gone.
```
Seats: each Staff has `deskId` (the id of a placed desk, or null while they have no desk). A person keeps their desk until that desk is sold or they leave; only then is a free desk assigned (the first free desk in placed order that faces the default camera, or the first free one when none does). Moving a desk keeps its sitter. The renderer and adjacency `paid` read `deskId`; nobody else changes seat when one person leaves.

Grid: OFFICE_STAGES[stage].grid = { w, h }, .door = { x, y }, .blocked = [[x, y], ...]. Tile (0, 0) is the back corner where the two visible walls meet; x runs along the right-hand back wall, y along the left-hand back wall. Item footprints come from ITEMS[itemId].footprint = { w, h } before rotation (rot 1 and 3 swap w and h).

### Actions
```js
{ type: 'placeItem', itemId, x, y, rot }      // buys and places; returns { ok, id }; reasons include 'Blocked', 'Out of bounds', 'Would block the path to a desk', 'Not enough cash'
{ type: 'moveItem', id, x, y, rot }           // free
{ type: 'upgradeItem', id }
{ type: 'sellItem', id }                      // half refund of total spent
{ type: 'retire' }                            // valid when an IPO is available or an acquisition offer is open; with via: 'ambition', see "What the company is for"
{ type: 'keepPlaying' }                       // valid only after the anniversary ending; clears gameOver, keeps flags.anniversaryScore, play continues
// REMOVED: buyItem (placement replaces it)
// hire gains the reason 'No free desk'
```

### Events
```js
{ type: 'era', eraId }          // an era arrived (UI shows the era card)
{ type: 'unlock', key }         // a system unlocked (UI slides in the menu button and posts a news line)
{ type: 'goal', goalId }        // a goal completed
```

## Speech vs Yak

Speech bubbles in the office and Yak messages are separate streams.

```js
{ type: 'say', id, week, staffId, text, toId, replyTo, tone, moment }   // spoken aloud in the office; tone: optional 'happy'|'annoyed'|'tired'|'questioning'|'excited'|'laughing'|'sighing' for voice barks (null lets audio infer it); toId: the person addressed (or null); replyTo: the say id this answers (or null)
                                          // moment: optional event id; marks the line as that staged moment's own (#627), so the renderer shows it during the moment's spotlight; unmarked lines near the moment are dropped, not delayed
```
- The renderer shows speech bubbles for `say` events only. A `chat` event is Yak only; the renderer may show a small typing emote on the author's character, never a bubble.
- `say` events are never added to `chatLog` and never appear in Yak.
- Spoken exchanges are between people in the office (not away); `toId` lets the renderer turn speakers toward each other.

## Content ladder state (Phase 6)

```js
lockdown: null | { since /* week */, until /* week */, stayerId /* staff id of the one person who never left, or null */ },
workPolicy: null | 'office' | 'hybrid' | 'remote',     // chosen when the lockdown ends; null before
pets: [{ id, species /* 'dog'|'cat' */, name, ownerId /* staff id, or null once the owner leaves */, arrivedWeek }],
rival: null | { name, founderName, logoColor, categoryId, strength /* 0..100 */, status /* 'rising'|'stalled'|'acquired'|'dead'|'merged' */ },
// Staff gains:
remote /* bool: working from home this week; the renderer hides them like 'away', ui marks them remote */,
strain /*0..100: exhaustion from load; high strain slows work and leads to burnout even when meaning is fine. Players see it as Energy, 100 - strain, rounded: the one number for how rested someone is*/,
call /* null, or during a video-call week { muted, frozen, badCamera } (booleans, rerolled weekly) for ui's call grid */,
```
- During a lockdown every staff member except `stayerId` has `remote: true`. The office stays placed but empty; ui may show a video-call grid of the remote staff using portraits.
- Under `workPolicy: 'hybrid'` the sim sets `remote` per person per week; under `'remote'` most staff are remote most weeks; under `'office'` nobody is.
- Pets are rendered in the office whenever their owner is present (or always, once `ownerId` is null and the pet has stayed as the office pet).

### Content ladder events
```js
{ type: 'incentive', staffId, reward /* 'finger_traps'|'balloons'|'caricature'|'melon_bar'|'music_night'|'waffle_party' */ }   // the Incentives Program rewards a top performer; the renderer stages it
{ type: 'incentive', staffId, reward: 'music_night', genre /* 'corporate_synthwave'|'motivational_polka'|'aggressive_bossa_nova'|'sad_lofi' */, dancers /* staff ids joining in */ }   // a staged dance break: the winner picks a genre through a decision, the room dims, the dancers dance to that genre's track, then everyone goes back to work
```

### Content ladder chunk (b): Meaning, Purpose, strain, incentives
```js
unlocks: 'meaning'                 // opens with the ChatGBT era; before it, ui shows mood and energy, not Meaning
purpose: null | { value /*0..100*/, mission /* mission id */, tests: [{ week, text, delta }] }   // set by the mission decision in Agents; moved by later test decisions
{ type: 'timeOff', staffId }       // 2 weeks away, strain recovers fast; reasons: 'No such staff member', 'They are away'
policies: 'no_crunch', 'incentives', 'crunch' // with unlock keys 'policy.no_crunch', 'policy.incentives', 'policy.crunch'; 'crunch' (Crunch Mode) opens at the first launch and excludes 'no_crunch': turning either on turns the other off
chat reaction key: 'no_at_channel'  // the @channel faux-pas reaction
```
- Rewards beyond balloons, caricature and waffle_party are toasts in ui; the renderer stages the three it has props for and treats the others as a small celebrate beat.

### Cancelling a project
```js
{ type: 'cancelProject', projectId }   // reasons: 'No such project'
```
- Removes an unfinished project of any kind. Its progress is lost and nothing is refunded; anyone assigned to it goes idle, and campaigns aimed at it end.
- Returns `{ ok: true }`, plus a chat line in the owner's voice (or the founder's) so the cancellation is visible in Yak.

### Late-game money sinks
```js
{ type: 'acquire', targetId }   // buy a company from state.market.forSale; reasons: 'No such company', 'Not enough cash'
state.market.forSale: [{ id, name, categoryId, arr, price, staff /* 1..3 */, expiresWeek }]
state.fame /* 0..100: softens churn and hiring costs; raised by fame campaigns, decays slowly */
state.office.expansion /* 0..3 HQ expansion steps; the renderer extends the HQ shell per step */
```
- An acquisition adds the company's product (with its customers) and staff to the player's company, and emits `chat` lines announcing it.
- HQ expansion steps each raise the staff cap; the renderer keeps the whole office within the Low quality budget at the maximum cap.
- `upgradeOffice` at the HQ buys the next expansion step: `office.expansion` +1 and an `officeUpgrade` event with `{ stage: 2, expansion }`. Gate reasons come from `officeGateReason`; past step 3 the reason is 'Already at the biggest office'.
- Desks at the HQ are capped at 30 + 5 per expansion step (45 at most). `buyItem` and placement refuse more with 'Desk limit reached'.
- `acquire` also needs a free desk for each incoming person; otherwise it refuses with 'No desks for their team'. Every staff member always has a desk.
- policies: 'top_pay' (Top-of-Market Pay) and 'office_upkeep' (Office Upkeep), unlocking at the HQ, with a weekly cost that scales with the company. ui reads the current cost from `policyCost(state, id)`.

### The Waffle Party is earned by a personal milestone
```js
{ type: 'incentive', staffId, reward: 'waffle_party', milestone /* 'launches'|'level' */, count /* the number reached */ }
```
- While the Incentives Program is on, a person earns the Waffle Party by crossing a big personal milestone: a set number of shipped launches they worked on, or a top level. Each person can win it at most once, and the company holds one at most every couple of in-game years, so a good run sees one to three. The thresholds live in `balance.js`.
- The timed reward ladder keeps its other rewards and no longer ends in the Waffle Party.
- Items carry an `outdoor` flag; the HQ roof terrace takes only outdoor items, and placement refuses others with 'Only outdoor items go on the terrace'.

### Per-person track record
```js
staff.record: {
  launches,        // shipped launches this person worked on (also drives the Waffle Party milestone)
  features,        // features built (engineering and design output, in whole features)
  prsMerged,       // flavour count derived from engineering output
  salesMrr,        // new MRR attributed to this person's sales work, in dollars
  deals,           // deals closed
  tickets,         // support tickets handled
  incidentsCaught, // incidents and rogue agents this person caught
  mentored,        // people this person mentored to a level-up
}
```
- Lifetime totals, starting at 0 on hire and kept when someone becomes an alum. Each counter only moves for work the person actually did, so a role's own numbers are the meaningful ones; ui shows the ones that fit the role.

## Staged props (#228)

Decisions whose text describes something physical show it in the office.

```js
// Event data (src/data/events.js), optional:
stage: { prop, anchor }            // anchor: 'wall' | 'subjectDesk' | 'kitchen' | 'door' | 'screens' | 'whiteboard'
// Choice data, optional:
grant:  { item }                   // buys and auto-places a real item (buyItem placement rules)
leaves: { prop, until, anchor }    // until: { item } | { weeks } | { flag }; anchor optional

state.pendingDecision.stage = null | { prop, anchor, x, y, staffId }   // tile resolved when raised; x, y null for 'screens'
// staffId: 'subjectDesk' only; whose desk it is: the subject's, or for an event with no subject (or one past its wait) someone present, a founder first; absent when it fell back to the back wall
state.office.props = [{ id, prop, x, y, since, until }]       // lingering props, at most B.officePropsMax (6), oldest dropped
```

- `prop` ids come from one shared prop set that art owns. sim may reference an id before art ships it; the renderer draws nothing for an unknown id.
- `grant` charges once. If the choice has a `cash` effect, that is the whole price and the item's own cost isn't added. Otherwise it charges the item's cost. The item's normal effects apply either way. If the item can't be placed, the choice is unavailable with the placement reason ('No room for it', 'Desk limit reached', 'Needs a bigger office'), never granted and refunded.
- `grant` replaces a `buyItem` effect on decisions.
- `until: { flag }` means the prop is removed once `state.flags[flag]` is set (truthy). `{ item }` means once an item of that id is placed. `{ weeks }` means that many weeks after `since`.
- An anchor of `'screens'` has no tile: the renderer shows the prop as an overlay on every monitor in the office, for as long as the decision is open. `leaves` can't use `'screens'`.
- A desk-staged event whose subject is away or remote waits, up to `B.deskStageWaitWeeks`. After that it's raised with someone present's desk instead, so nothing queued behind it stalls.
- An anchor of `'whiteboard'` resolves to a placed whiteboard or whiteboard_wall, else the back wall as `'wall'` does.
- `leaves` uses its own `anchor` when it sets one; otherwise it takes the stage prop's tile, or the back wall when there is no stage. The sim removes a prop once its `until` is met; the renderer diffs `office.props` and needs no new events.
- Old saves load with `office.props = []`.

## The first user test (#2623)

Behind `B.pacing.firstTest`. With it off, `first_user_test` keeps today's choices and effects, and `userTest` stays null. With it on, the stranger always gets stuck on one real problem of the first product, and the choice decides whether it is fixed before launch.

```js
project.userTest = null | { problem, fixed }   // problem: a key of FIRST_TEST_PROBLEMS; fixed: null until the player answers, then true or false
product.userTest = null | { problem, fixed }   // the project's, copied at launch

FIRST_TEST_PROBLEMS   // sim data, { [problem]: { stuck, work, fixed, notFixed } }
// stuck: what the stranger does, for the result line; work: what the project is doing after Watch; fixed, notFixed: the critic's quote at launch
// keys: 'save_button' | 'long_form' | 'ok_cancel' | 'logo_click'
```

- The problem is picked from the seed when the question is raised, without drawing from `state.rng`. It is known before the card opens, so the renderer can show the stranger getting stuck on it.
- **Watch in silence** (choice 0) sets `fixed: true` and adds `B.firstTest.fixWork` to the work the project needs. **Explain** (1) and **Skip** (2) set `fixed: false`. Explain raises team meaning, and Skip takes `B.firstTest.skipWork` off the work.
- At launch, `fixed: true` adds `B.firstTest.reviewBonus` to every outlet's score, at most 10 each, before their mean is taken. `reviewBase` doesn't include it, so a later update keeps the bonus in `score`.
- One quote at launch is about the problem: the highest score's after `fixed: true`, the lowest score's after `fixed: false`. Its score doesn't change.
- The question never runs out. If the project is cancelled before the question was shown, the question goes away unseen and `fixed` stays null.
- A first product whose work is done holds its launch until the question has been shown, for `B.firstTest.holdWeeks` weeks at most from the week the work was done. It stops waiting as soon as the game warns about cash (`cashWarning(state)`, checked every week of the hold), so waiting never costs a company that is short of money. Either way it then launches, the question goes away unseen, `fixed` stays null, and the launch doesn't mention the problem.
- `awaitsFirstTest(state, project) -> boolean` (pure, from `src/sim/index.js`) is true while a project's work is done and the question is still waiting to be shown. ui says then what the launch waits for.
- Once the work is done, Skip's hint and effect say that the product launches right away.
- ui shows `work` as the project's current work while `fixed` is true and the project isn't finished.
- Updates and later products never have a `userTest`. Old saves load a missing one as null, and a test that was already answered stays as it was.

## Yak reply prompts (#16)

Some staff posts in Yak carry two or three founder replies. They're small, low-stakes choices. Big-stakes choices stay as decision popups.

```js
state.chatPrompts = [ChatPrompt]   // open prompts, plus resolved ones kept for B.chatPromptsKept weeks so ui can show them as answered
ChatPrompt = {
  id,                // 'cp12', from its own sequence (state.flags.promptSeq), so prompt ids never shift other ids
  kind,              // template id in src/data/prompts.js, or the event id for an event delivered as a prompt
  chatId,            // the chatLog message the options hang under
  channel, fromId,   // copied from that message; fromId is a staff id, or null for bots
  week,              // week opened
  expiresWeek,       // resolves as ignored when state.week reaches it, unless shownWeek is set under B.pacing.shownExpiry
  shownWeek,         // null until the prompt is on screen (promptShown)
  options: [{ label, hint, available, reason, opens? }],   // 2 or 3; hint states the effects, as decision choices do; opens: optional { panel, arg? } as in Advice.target, the menu ui opens after the answer succeeds, e.g. { panel: 'office', arg: 'desk' } to place a desk
  resolved: null | { choice, week, replyId },       // choice: index, or null when ignored; replyId: the founder's chat id, or null
  stage: null | { prop, anchor, x, y, staffId },   // an event delivered as a prompt keeps its staged prop, resolved as for pendingDecision.stage
  subjectId: null | staffId,                       // the event's subject, as pendingDecision.subjectId; moments cast the subject first
  size,                                            // 'small' for a small decision that opened as a prompt (#2248), null for an ordinary prompt
}
```

### Events: Yak reply prompts

```js
{ type: 'chatPrompt', promptId, chatId }            // a prompt opened; its chat event comes earlier in the same tick
{ type: 'chatPromptResolved', promptId, choice }    // choice: index, or null when it expired unanswered
```

### Actions: Yak reply prompts

```js
{ type: 'answerPrompt', promptId, choice }
// { ok: false, reason } with 'No such prompt' | 'Already answered' | 'That has gone quiet' | 'Invalid choice'
// or the option's own requirement reason (the same strings as decision choices)
```

- The founder's reply and the poster's follow-up are ordinary chat events with `replyTo = chatId`. The founder's line has `fromId` set to a founder's id.
- `answerPrompt` works while paused, like `resolveDecision`, and never opens a popup. An option's `opens` is acted on by ui after a successful answer: it opens that menu or mode (`{ panel: 'office', arg: 'desk' }` enters desk placement, the same entry as hiring with no free desk; with no room or cash it opens the office menu, which says why). Ignored or refused answers open nothing.
- At most `B.chatPromptsOpen` prompts are open at once. A new prompt opens at least `B.chatPromptGapWeeks` after the last one.
- Prompts are triggered by real state: strain or burnout, a live incident, a launch week, rival news, or a project running late.
- Option effects use the same keys as decision effects. An ignored prompt has its own small consequence, stated in its template.
- Copy follows the voice guide and the era gates.
- Prompt randomness (trigger rolls, template and text picks) comes from its own stream, seeded by the game seed, the week and `promptSeq`, so with prompts disabled a seeded game matches one without the feature.
- An event from `src/data/events.js` delivered as a prompt keeps its `stage`: the prop, and any moment the renderer plays for it, show in the office while the prompt is open, exactly as they would behind its decision card. Its choices' `grant` and `leaves` apply when it's answered, or with the default choice when it expires.
- For an event delivered as a prompt, the default choice when it expires is its mildest outcome: the smallest cost to the subject, or with no subject the smallest cost overall (no effect, if one choice has none). The player never takes a penalty for a prompt they may not have seen, and an unanswered prompt never grants an item or a pet: when the mildest choice would grant an item or a pet, the default is the mildest choice that doesn't. Small props a choice leaves behind are fine. Template prompts from `src/data/prompts.js` keep their own stated consequence for being ignored.
- Old saves load with `chatPrompts = []` and `flags.promptSeq = 0`.

## Yak quick posts (#16)

The founders can post a ready-made message in Yak. The team reacts, and a post that fits the moment lifts morale, while a badly timed one backfires.

```js
postOptions(state)   // pure export from src/sim/index.js
// -> [{ id, label, icon, hint, channel, available, reason, readyWeek }] in a fixed order
// [] when B.postsEnabled is false; ui hides the Post control when the list is empty
// id: 'pep_talk' | 'who_broke_prod' | 'meme' | 'pizza' | 'announcement'
// hint states the likely effect; channel is where the post appears; reason says why an unavailable post is greyed out;
// readyWeek is null when ready, else the week its cooldown ends
```

### Events: Yak quick posts

```js
{ type: 'posted', id, chatId, outcome }   // outcome: 'landed' | 'flat' | 'backfired'; the post's chat event comes earlier in the same dispatch
```

### Actions: Yak quick posts

```js
{ type: 'postMessage', id }
// { ok: true, outcome, chatId }
// or { ok: false, reason } with 'Unknown message' | 'Posted recently' | 'Ready in N weeks' | 'Not enough cash' | 'Posts are off'
```

- The post is an ordinary chat event with `fromId` set to a founder's id. It carries its final emoji reaction counts, picked for the outcome and the team's mood, so there is no separate reaction event.
- One to three staff replies follow over the next one or two ticks, as chat events with `replyTo` set to the post's id. They are queued in `state.flags.posts`.
- `postMessage` works while paused, like `answerPrompt`, and emits the post and `posted` from the dispatch itself.
- The cooldown, repeat memory and reply queue live in `state.flags.posts`, keyed by post id. Repeating a kind inside `B.posts.repeatWeeks` makes it `flat`: no effect, lukewarm replies.
- The outcome follows from state (an outage, low morale, recent news), not from a roll. Randomness picks only reactions, repliers and text, from its own stream seeded by the game seed, the week and a post sequence, so a game with no posts matches one without the feature.
- Bots never post.
- Every number is in `B.posts`, and `B.postsEnabled` turns the feature off.
- Copy follows the voice guide and the era gates.
- Old saves have no `flags.posts` and load with every post available.

## The company's color and motto (#3331)

```js
state.founding.logoColor   // a CSS hex color picked at founding, fixed for the run
state.founding.tagline     // the motto: the player's own text, '' when they left it empty, fixed for the run
state.flags.motto          // { told: [jokeId], next: week }, saved: the Yak jokes about the motto already told, and the first week the next may come; absent until the first
```

- Both are looks only. No rule, number or draw of the main random stream depends on them, so a company with a motto plays exactly like one without.
- Render and ui read both from `state.founding`, and only there. The motto is shown as text, never as markup, and leaves no gap when it is empty.
- The jokes are ordinary chat events, never important, so they raise no unread count. Each comes at most once per company, spaced by `B.motto`, and none when the motto is empty.
- The first line of a joke carries `rare: true`. On any chat event it means: an ordinary conversation the player will hardly get another chance to see. The Yak pacer starts it before other ordinary conversations that wait and lets it wait longer than they may. It never goes before important posts or answers to the player, UI shows it like any other post, and nothing but the pacer reads it. Absent means false.
- Old saves have no `flags.motto` and can get every joke.

## Growth events (#549)

People's growth is announced as events, so render, ui and audio can make it visible. Speech bubbles and the #wins lines stay. The sim emits no toast for a promotion or an earned trait: ui shows those from `promoted` and `traitEarned`.

### Events: Growth

```js
{ type: 'levelUp', staffId, level, gains }          // one per level gained; gains: { [skill]: n } added by that level
{ type: 'promoted', staffId, seniority, salary: { from, to } }   // seniority: 'mid' | 'senior'; salary: a week, before and after, as in trainingLanded; follows the levelUp that caused it, same tick
{ type: 'traitEarned', staffId, traitId, source }   // source: 'record' | 'training'
{ type: 'skillTrained', staffId, skill, gain }      // when a training program raises a skill
```

- Emitted by the tick exactly where the change happens. They draw no randomness, so balance can't move.
- Founders emit them too.
- The sim emits every event. Throttling at high speed is the job of render, ui and audio.
- The big tier uses state, not new events: `p.path` set by `choosePath`, and `p.legend`, which also keeps its existing `celebrate` event.
- Each staff member keeps a growth history, so the staff card's timeline survives a reload:

```js
p.growth = [{ week, kind, detail }]   // newest last
// kind: 'level' { level, gains } | 'promoted' { seniority } | 'trait' { traitId, source }
//     | 'trained' { program, stats, breakthrough, idea } | 'path' { pathId } | 'legend' {}
```

- Entries are recorded at the same moment as the matching event.
- Milestones ('promoted', 'trait', 'path', 'legend') are kept for good. 'level' and 'trained' entries are capped at `B.growthHistoryMax`, and the oldest of those drop off first.
- Candidates start with `[]`. The history leaves with the person.
- It draws no randomness. Old saves load a missing `growth` as `[]`.

### Level, skills and mentoring (#2572)

A person has a level, four skills, Meaning and Energy. How fast they work and how well they know the systems both come from the level.

```js
personKnowHow(p) -> 0..100          // pure export from src/sim/index.js: how well this person knows the systems, worked out from the level; read wherever a rule or a panel ranks or weighs people by it
{ type: 'setMentee', staffId, menteeId }   // -> { ok: true }; staffId: the mentor; menteeId: the junior, or null to stop
customerPrice(state, category) -> { base, pays, sizeOff, salesAdd }   // pure export from src/sim/index.js: what a customer of a new product in this category pays a month
// base: the category's price; pays: what a customer really pays now, in dollars with cents
// sizeOff: 0..1, the share the company's size takes off; salesAdd: 0..1, the share its salespeople add
forSaleIncome(state, targetId) -> number | null   // pure export from src/sim/index.js: what a company in state.market.forSale would really bring in a year at yours, in dollars, after the price rule at your size with this deal added; null when there is no such company
flags.sizeEaseWeek: number   // saved; the week a save from before the size rule was loaded; absent in every other company
```

- **The price a customer pays is always shown.** Prices slip as monthly revenue grows, and good salespeople win part of that back. Wherever UI shows a category's price, it shows `pays`, with a reason for each of `sizeOff` and `salesAdd` that is 1% or more. It never works a price out itself. A boxed product keeps its fixed price and has no such reason.
- **Support matters more to a bigger company.** Over the same range of monthly revenue as the price (`B.companySize`), customers whose tickets go unanswered leave up to twice as fast. Where UI warns that support can't keep up, it says that customers are leaving because of it.
- **A save from before the size rule eases into it.** The first load of one without the rule sets `flags.sizeEaseWeek`, once. Over the next 13 weeks, the company's size grows from nothing to its full value, for the price and for unanswered support alike. In the first of those weeks, one important Yak message says that customers have started to haggle and by how much at most, unless that is under 1%. A new company never has the flag, and nothing changes for it.
- **A company for sale promises what it brings in.** UI shows "Revenue a year" and "Pays back in" from `forSaleIncome`, not from the listed revenue. The asking price and the customers are as listed.

- **Level:** each level means more work done and better know-how (`B.levelOutput`, `B.knowHow`). Nobody has a speed or a know-how number of their own, so no screen shows one: not on a person, a candidate, in Compare or on the training card. A person's page says what a level does. The company's Know-how meter (`institutionalKnowledge`) stays.
- **The main skill counts in every job.** Support uses `polish`, sales uses `features`, marketing uses `novelty`, and security and checking the agents use `reliability`. Project work uses the skills as before.
- **Mentoring is not an assignment.** The mentor keeps their job and does all of it, and `menteeId` says who they mentor.
  - A mid or senior can mentor one junior, and a junior has one mentor.
  - It ends when the junior is promoted or either of them leaves the company: the sim sets `menteeId` to null.
  - While either of them is away it pauses, and `menteeId` stays.
  - Setting a different `menteeId` replaces the old one.
- **Refusals of `setMentee`:** 'No such staff member' | 'Only mids and seniors can mentor' | 'Mentors need a junior to mentor' | 'Already has a mentor' | 'They are on sabbatical'. Stopping is never refused, and it's fine when there is nothing to stop.
- **`assign` with the type 'mentor'** is refused with 'Unknown assignment'. An event choice that pairs a junior with a mentor sets `menteeId` and moves nobody.
- **What used to give a person know-how gives xp** or faster learning instead, items, policies and choices alike.
- **Saves:** `speed` and `knowledge` are dropped on load, and the level stays. Someone on the old `mentor` assignment keeps their junior in `menteeId` and goes to their role's usual job. No SAVE_VERSION change.

### How often someone can train (#2301)

```js
careerPaths(state, role) -> [path]   // pure export from src/sim/index.js: the career paths a new senior in this role can choose now, as in src/data/paths.js, without those whose text names something the era hasn't got yet. A senior may wait with the choice (`pathPending`); someone who already has a path keeps it
trainReason(state, staffId, program?) -> string | null   // pure export from src/sim/index.js: why this person can't train now, in the words `train` refuses with, or null
```

- One training per person every `B.trainingGapWeeks` weeks, counted from `trainedWeek`. The wait is shared by all three programs.
- During the wait `train` refuses with 'Trained recently. Can go again in N weeks' ('1 week' for one).
- Without `program`, `trainReason` leaves cash out, so UI can say whether the person is free to train before a program is picked.
- The training card shows when someone can go next instead of hiding them, and its buttons are off with the reason beside them.
- Saves without `trainedWeek` load with it null, so everyone in them can train at once.

### Training lands on the return (#2252)

Paying and going stay as they are. What a program gives arrives when the person is back, all at once, with one event that a scene can be staged from.

```js
p.training = null | { program, focus, startWeek, landsWeek }   // the training a person is on; focus: a skill name, workshop only, else null

trainOffer(state, staffId, program, focus?) -> null | {        // pure export from src/sim/index.js: what the program can give this person, for the card before paying
  skills: [{ skill, min, max }],                               // 1 or 2; the range each can rise by, capped at 100. skill is null for a conference's second one when the role uses several others: it is picked on the return, and the card says "one other skill"
  xp, meaning: { min, max }, brand, awayWeeks, cost,
}

{ type: 'trainingLanded', staffId, program, focus,
  first,                               // bool: the company's first landing of this program
  stats: [{ key, from, to }],          // in reveal order; key: a skill name | 'meaning'
  level: { from, to }, promoted: null | 'mid' | 'senior', salary: { from, to }, legend /*bool: this landing made them one*/,
  breakthrough: null | { traitId } | { skill, gain },
  idea: null | { category, angle } }

state.training = { sinceBreakthrough, lastBreakthroughWeek, lastIdeaWeek, landed: { [program]: count } }
state.comboIdeas = { ['cat:angle']: { staffId, name, week } }   // ideas brought back from training and not launched yet
```

- **Going:** `train` takes the cost, sets `trainedWeek` and `training`, and sends the person away for a conference or a course. It gives nothing yet and no longer emits `skillTrained`.
- **Landing:** in the tick of `landsWeek`. That is the week the person is back from a conference or a course, and the next week for a workshop, whose person never leaves: time off that falls due while `training` is set starts after the landing. `training` goes back to null and everything lands in that tick: skills, xp, meaning and brand.
- **Reveal order of `stats`:** meaning, when it moved; then the skills, smallest rise first and biggest last, and on a tie the role's main skill last. A skill that rolled 0 is listed with `from === to`. Brand is left out.
- **Which skills:** a workshop raises the chosen one and always gives something. A course raises the two skills the person's role uses most, and a conference their main one and one other the role uses, picked on the return. A role that uses one skill gets both rolls on it. If every roll is 0, the main skill gets 1.
- **Results vary** within the ranges in `B.training`. The rolls come from a random stream of their own, so a game in which nobody trains is unchanged.
- **Level-ups and a promotion from the training's xp happen in the same tick.** Their own events still follow (`levelUp`, `promoted`), and `trainingLanded` comes first, with `stats`, `level` and `salary` already covering them, so a scene shows one old and one new value for each. `skillTrained` is emitted for each skill that rose, and its `gain` is the training's part only, without what a level-up added.
- **One reaction per landing:** for a person with a `trainingLanded` in a tick, render, ui and audio skip the separate badges, bubbles and sounds of their `skillTrained`, `levelUp`, `promoted` and `traitEarned` in that tick.
- **Breakthrough:** a return from a conference or a course has the chance `B.training.breakthrough`, at most once every `B.training.breakthroughGapWeeks` in the whole company. It is certain on the first return allowed once `sinceBreakthrough` reaches `B.training.breakthroughSure`; the yearly limit wins, and the count keeps running meanwhile. Workshops don't count. Half the time (`B.training.breakthroughTrait`) it is a new trait without a drawback, which also emits `traitEarned` with source 'training'. Otherwise, or when the person has no room for a trait or has every one on their role's list, the main skill gets `B.training.breakthroughSkill` instead of its roll; at 100, the role's next skill with room gets it. With no room anywhere there is no breakthrough, and the count carries on.
- **Idea:** a conference or a course can bring one back (`B.training.idea`, by program), at most one every `B.training.ideaGapWeeks` in the whole company. It is a category and angle with a fit of `B.training.ideaFit` or more that isn't in `discoveredCombos`, isn't being built in `state.projects`, and that the player can build now. Agentic angles and compliance-heavy categories are left out, as in the filled-in product. It is added to `discoveredCombos` and `comboIdeas`, and leaves `comboIdeas` when the pair launches. Until then ui names whose idea it is on that pair in New product and Reports; `name` keeps it readable if the person leaves. When no pair is left, nothing happens.
- **Leaving early:** if the person leaves the company or the run ends first, nothing lands and the cost isn't returned.
- `growth` keeps its 'trained' entry, recorded on landing: `{ program, stats, breakthrough, idea }`. Entries from older saves carry `{ skill, gain, program }`, and readers accept both.
- **Old saves:** a missing `training` loads as null on a person and with zero counts and null weeks on the state, and a missing `comboIdeas` as `{}`. Someone already away on a course in such a save has had its gains, so nothing lands when they return.
- Several people can land in one tick. Each gets an event, and how they share a scene is up to render and ui.

### Big trainings and learning at work (#3423)

A few big trainings are a choice about time, and small training is one setting for the company. The rules, tables and refusal wording are the designer's, on #3423, and every number is in `B.bigTraining`. The whole feature sits behind `B.bigTraining.enabled`. While that is false, none of the fields below are set, the actions below are refused, the two training sections above apply as written, and a seeded game matches one without the feature.

```js
state.bigTraining = { offers: [trainingId], until /*week the offers change; null until the first ones are drawn*/, used /*bool: one was started from these offers*/,
  current: null | { trainingId, staffIds, startWeek, landsWeek } }
// trainingId: 'shipping_school' | 'design_school' | 'reliability_camp' | 'idea_lab' | 'masterclass' | 'grand_tour'
state.learning = { level /*'none' | 'little' | 'regular' | 'lot'*/, changedWeek /*or null*/ }
p.learned = { toward /*0 to 1, to the next point*/, year: { [skill]: n } /*points this game year*/ }
p.bigTrainedWeek, p.conferenceWeek   // the week they last came back from one, or null
p.training = { program /*workshop|conference|course, or a trainingId*/, focus, startWeek, landsWeek }   // focus: null, except in a workshop from an older save

{ type: 'startBigTraining', trainingId, staffIds }
{ type: 'setLearning', level }
{ type: 'conference', staffId }

{ type: 'bigTrainingStarted', trainingId, staffIds, landsWeek }
{ type: 'trainingLanded', ..., group /*trainingId, or null*/ }   // as above; `program` is the trainingId too, and `first` counts per trainingId
{ type: 'conferenceBack', staffId, meaning: { from, to } }

// pure exports from src/sim/index.js; they work while paused and draw no game randomness
bigTrainingReason(state, trainingId, staffId?) -> string | null   // why it can't start, or why this person can't go; without staffId, about the training itself
bigTrainingPreview(state, trainingId, staffIds) -> { ok, reason, cost, weeks, backWeek,
  gains: [{ staffId, skills: [{ skill, min, max }], meaning: { min, max } | null }],   // capped at 100
  brand, ideaChance, worse }
learningPreview(state, level) -> { workTime /*share, 0 to 1*/, skillAYear, xpAYear, learns /*number of people*/, full /*number of people with nothing left to learn*/, worse, reason }
conferenceReason(state, staffId) -> string | null
// worse: [{ label, from, to, unit, project }], as in restOptions, for all the people together
```

- **`train` is refused** while the feature is on. Workshop and course are gone, and `conference` is the only program for one person. `trainReason` and `trainOffer` stay for the feature switched off.
- **One big training at a time,** and one from each set of offers. The offers are drawn from a random stream of their own. There can be fewer than three, when too few trainings would help anybody.
- **Away together, back together.** Everybody who went lands in the tick of `landsWeek`, one `trainingLanded` each with the same `group`, so render, ui and audio stage one scene for all of them. Afterwards `jobAfterLeave` says what they return to.
- **Somebody who leaves the company** while away drops out of `current.staffIds`, and the others finish. When nobody is left, `current` goes back to null.
- **Learning at work has no event.** `skillTrained` is not sent for it. The person's page reads `p.learned.year`: "Better at Polish this year: +2". Setting the level the company already has changes nothing and doesn't start the wait.
- **Learning at work also gives XP,** `xpAYear` over a year of work at that level. A level-up it leads to happens as usual, with its own `levelUp` event.
- **What learning costs is in every estimate.** Work done, project weeks and staffing needs all count it, so no screen shows a date that leaves it out.
- **UI never hides a cost.** The price, the weeks away and every line of `worse` stand above the button and change as people are picked. Two exceptions: a line whose two numbers read the same once rounded for display is left out, and when that leaves none, the screen says that it hardly slows anything down. And where fewer than two rows of the list would fit above them, the lines may fold: the heaviest stays, and the button that opens the rest says how many costs are behind it. A person who can't go is shown with the reason, not left out.
- **Nothing asks or reminds.** No ask, mission, advisor or Yak prompt tells the player to start a big training. When learning opens, the usual "New" note says so once.
- **The conference** gives Meaning only: no skill, XP or brand. Whoever is at one has `p.training` set with the program 'conference', and comes back with `conferenceBack`, not `trainingLanded`. `restOptions` offers it as kind 'conference' in the place of 'course', to somebody `conferenceReason` allows.
- `growth` records a big training as a 'trained' entry with the trainingId as `program`.
- **Older saves:** the new fields load as no offers, learning 'none' and null weeks, and the first offers are drawn in the first week. Somebody already in a workshop, course or conference finishes it under the rules above, with a `trainingLanded` whose `group` is null. While `conferenceWeek` is null, `trainedWeek` counts for the conference's wait. It never blocks a big training.

### Falling products (#3457)

A product carries the "Falling" mark only when it matters and is losing customers fast. The mark says why, and a good update turns the product around. The rules, tables and wording are the designer's, on #3457, and every number is in `B.falling`. The whole feature sits behind `B.falling.enabled`. While that is false, none of the fields below are set, no event below is sent, both exports return null, and a seeded game matches one without the feature. It isn't made to run together with `B.pace.enabled`.

```js
product.falling = null | { since /*week*/, reason /*a productCauses key*/ }
product.recent = [customers]   // the last 5 weeks, oldest first; [] for a boxed product
project.fix = null | { reason, stat /*'features' | 'polish' | 'reliability' | 'novelty', or null*/, effort, skill }   // updates only; effort and skill are running sums for the crew's average
state.flags.fadeFrom           // the week the switch came on in an older save; absent otherwise

{ type: 'productFalling', productId, reason }    // once, when the mark comes on
{ type: 'productTurned', productId, version }    // after an update that shipped with the mark up: the mark is off and the product is gaining customers again

// pure exports from src/sim/index.js; they work while paused and draw no game randomness
fallingInfo(state, productId) -> null | { since, loss /*share of customers lost in 4 weeks; for a boxed product, the drop in sales*/,
  share /*of product income*/, reason, detail, cost, stat, fix, updating /*bool*/ }   // null without the mark; detail, cost and fix as in productCauses
updatePreview(state, productId, staffIds) -> { reason, stat, fit /*0 to 1*/, outlook /*'little' | 'some' | 'good'*/,
  soon /*how many weeks too early it would ship to count in full, or 0*/, weeks /*until it ships, or null when nobody is picked*/, worse }   // worse as in bigTrainingPreview
suggestUpdateCrew(state, productId) -> { staffIds /*ticked when the window opens; may be empty*/,
  better: [{ staffId, value /*their skill in what's needed*/, assignment }] }   // up to 3, best first, only people who beat the best one ticked; null with the switch off
```

- **The mark is state, not a guess from this week's figures.** It comes on and goes off at different limits, so it doesn't flicker. Every screen reads `product.falling` or `fallingInfo`, and none works it out from customers itself.
- **`reason` can change from week to week** while the mark is up, without a new event.
- **The mark's reason and the update's reason can differ.** The mark names the biggest cause something can be done about, such as support. An update works on the biggest cause an update puts right, and `updatePreview` and `project.fix` hold that one, fixed in the week the update starts. When the two differ, UI says that the mark's reason is the bigger problem.
- **It stays up while an update is being built,** with `updating` true, so the row can say that the next version is on its way.
- **Some reasons no update helps with** (upkeep, bugs, support, migration, trust, compliance). In `fallingInfo`, `stat` is null then and `fix` is the fix `productCauses` offers. In `updatePreview`, `stat` is null only when the product has no cause an update puts right.
- **Who builds an update decides how much it brings.** The crew's skill in `stat`, weighted by the work each of them put in, sets the freshness the product gets back. An update soon after the last release brings only part of it, and `soon` says for how long.
- **`updatePreview` works for every product,** with or without the mark, and with nobody picked. It never promises a number of customers; `outlook` is the only forecast.
- **An update never lowers a product's score,** whoever builds it. A poor crew still costs their time and brings little freshness.
- **The suggested crew is good at what the update needs, and can hold up a new product.** `staffIds` holds only people with `B.falling.suggest.good` or more in it: first those who can be spared, then, while there are fewer than two, the best from new products, at most one from each and never the only one at work on it. It can be one person or nobody. When it's empty, nobody is ticked and UI says to wait until somebody good is free. Starting it with the agents alone stays possible. For everybody ticked from a new product, UI names that product and how much later it ships. UI names everybody in `better` with what they are on, and one tap adds them. The window and the test players both use this export, so they can't drift apart. Anything that isn't an update keeps today's suggestion.
- **UI never hides a cost.** `outlook` and every line of `worse` stand above the button and change as people are picked, with the same two exceptions as for big trainings.
- **Products without an update for a year and a half lose extra customers,** marked or not. That is part of the cause `age`, whose `detail` names the time: "a year and a half" up to two years, then the years.
- **A small product that is dying gets no mark.** Its page shows the loss.
- **`productTurned` is a good moment, and rare.** It is sent at most once for each update. A product that only stops losing customers sends nothing.
- **Older saves:** `falling` loads as null and `recent` as empty, so the mark needs a few weeks of figures first. `fadeFrom` keeps old products from collapsing on the day the switch comes on. An update already under way takes the reason of that week, and only the work from then on counts for its crew.

## Advisors (#808)

Three advisors (a CFO, a people lead and a tech lead) comment on what the player can already see. They offer a trade-off, never an order, and never reveal a hidden number, odds, threshold or future event. The player mostly asks for them; the sim pushes one line on its own only rarely.

### Sim API: Advisors

```js
advice(state) -> Advice[]   // pure read: changes nothing and draws no game randomness; ranked by severity (highest first), then key; a single { key: 'fine', severity: 1, target: null, ... } when nothing applies, so the panel is never empty
Advice = {
  key,           // stable topic id: 'runway', 'burnout', 'debt', 'busFactor:<staffId>', 'unusedPolicy:<policyId>', 'era:<eraId>', 'oneProduct', 'migration:<productId>', 'juniors', 'squadIdle:<squadId>', 'fine'
  advisor,       // 'cfo' | 'people' | 'tech'
  severity,      // 1 worth a thought, 2 soon, 3 urgent
  tier,          // how bad, within its key (runway: 1 under 12 weeks, 2 under 8, 3 under 4); a dismissed key returns when its tier rises
  text,          // the advisor's line, in the game's voice
  why,           // the visible fact behind it, short: 'Runway: 11 weeks at this burn'
  target,        // { panel, arg } | null: the menu that shows the fact ('build'|'staff'|'office'|'reports'|'marketing'|'policies'|'ops'|'models'|'automation'|'mail', ui's menu ids); arg e.g. a staffId
  cooldownWeeks  // how long an unprompted push of this key rests
  since          // the game week this topic's current episode began: when its key started applying. A key that stops applying and later returns starts a new episode; a tier change within an episode keeps since
  options        // [{ text, target }]: two or three things the player could do about it, each a real action available now
                 // text: short, a suggestion not an order ('Put someone on sales', 'Send Priya on time off'); no menu name in it, the target names the place
                 // target: { panel, arg?, assign?, tab?, focus?, menteeId?, note? }: the menu where it's done, as in Advice.target, plus optional landing hints for ui:
                 //   assign: { type, targetId|null }, with panel 'staff' and a staffId arg: the assignment ui preselects and highlights in that person's work picker
                 //   tab: 'hire', with panel 'staff' and no arg: open the Hire tab
                 //   focus: 'training'|'timeOff'|'mentor', with panel 'staff' and a staffId arg: highlight that control on the person's screen
                 //   menteeId: with focus 'mentor', whose arg is the mentor: the junior ui preselects there; it takes effect only when the player confirms
                 //   note: one line ui shows beside the control saying why ('Working next to Priya on Ledgerly v2 spreads what she knows.')
}
```

- Each trigger reads a number some panel already shows (runway, burnout count, comprehension debt, one person's share of the team's know-how, juniors without a mentor, a product's migration date, the current era, MRR share, unlocked but unused policies).
- A key the player dismissed at its current tier or lower is left out.
- Options only name actions that exist and are open to the player now: a policy option appears only when that policy is unlocked; a person option names someone who's in.
- Options are offered, never taken: nothing in the sim acts on one. Choosing an option only opens its panel (ui); a preselected `assign` is a suggestion that takes effect only when the player confirms it.
- An option lands on a control that does what its text says. When no control can (nobody free, nothing to assign), the option is left out or offers the Hire tab instead.
- `'fine'` offers one or two light options (start a project, look at hiring); every other key offers two or three.
- `target.arg` by panel: a staffId for `staff`, a policyId for `policies`, a productId for `reports`, `marketing` and `build`, an itemId for `office` (enters placement of that item), a squadId for `squads` (the Squads tab in Staff, scrolled to that squad), a mailId for `mail` (that mail open in the reading pane); other panels take no arg.
- Line choice uses its own stream seeded from (seed, week, key), so advice never moves the game's course.

### State: Advisors

```js
advisors: { dismissed: { [key]: tier }, pushed: { [key]: { week, tier } }, lastPushWeek /*number|null*/, noticed: { [key]: week } }   // default { dismissed: {}, pushed: {}, lastPushWeek: null, noticed: {} }
```

- Old saves load a missing `advisors` with the default.
- `noticed` is written by the weekly advisors system (order 96): a key that applies and isn't in `noticed` gets the current week, and a key that no longer applies is removed, along with its dismissal and push. `'fine'` is tracked the same way, as the key that applies when nothing else does.
- `advice(state)` stays a pure read. A key that applies but isn't in `noticed` yet (it became true earlier this week, before the system ran) reports `since: state.week`.
- Old saves load a missing `noticed` as `{}`.
- Entries for keys that no longer apply are pruned weekly.

### Actions: Advisors

```js
{ type: 'dismissAdvice', key }   // -> { ok: true }; silences the key until its tier rises. A key no longer in advice(state) is a no-op that still returns ok, since the line may have changed as the player clicked.
```

### Events: Advisors

```js
{ type: 'advice', key, advisor, severity, tier, text, why, target }   // the rare unprompted line; ui shows it as the advisor's peek (a portrait and one line that slide in, then tuck away), never in Yak
```

- Pushed by the `advisors` system (order 96, after `history`). At most one every `B.advisor.pushGapWeeks` game weeks, only at severity 3, never in a week that raises a decision or a staged prompt.
- A key isn't pushed again within its `cooldownWeeks` unless its tier rose.
- The sim always computes and emits. The On / Quiet / Off setting lives in ui's settings store, not in state: On shows pushes and the panel, Quiet ignores `advice` events, Off hides the panel. Bot games end identically whatever the setting.

## Things the player left (#2611)

"Leave it" on a row of the "things need you" list has to survive saving and loading. The sim only stores what was left. It never reads it, so it changes nothing in how a game plays.

```js
state.needsLeft: { [key]: { week, level } }   // default {}; week: when it was left; level: how bad it was then, as ui counts it

{ type: 'leaveNeed', key, level? }   // -> { ok: true }; stores { week: state.week, level: level ?? 0 }, replacing an earlier entry for the key. Refusals: 'Bad key' | 'Bad level'
{ type: 'returnNeed', key }          // -> { ok: true }; removes the entry. A key that isn't there is a no-op that still returns ok
```

- Keys belong to ui, one per problem and subject (`weak:<productId>`, never a count). The sim doesn't interpret them.
- A key is a non-empty string of at most 80 characters, and a level is a finite number.
- ui decides when a left row returns. It sends `returnNeed` once, when the problem is over, so the same problem starting again is a new row.
- The rows for maintenance and for a person with nothing to do stay away for at least 52 weeks from `week`, even if the problem goes away and starts again in between.
- At most 100 entries. When one more is left, the one with the oldest `week` goes, and among equals the first one stored.
- Neither action pushes an event or draws from `state.rng`, and bots never send them.
- Old saves load a missing `needsLeft` as `{}`.

## Squads (#938)

Named groups the player staffs and posts as a unit. A layer over per-person assignments: posting a squad dispatches the ordinary assignment for each member, so output, maintenance and oversight work as before. People outside any squad are unaffected.

```
state.squads = [{ id, name, memberIds: [staffId], leadId: staffId | null,
                  posting: { type: 'project'|'maintenance'|'support'|'idle', targetId },   // targetId: a projectId for 'project', else null
                  afterLaunch: 'upkeep'|'maintenance', benchUntil: week | null, cohesion /*0..1*/, formedWeek, postedWeek, crewIds: [staffId] }]   // postedWeek: the week the current posting began (formedWeek for a new squad)
```

- At most 6 squads. A person is in at most one squad; membership lives only on the squad, and ui looks it up there.
- A member whose assignment doesn't match the squad's posting is "on loan". That is derived, never stored. A plain `assign` of a member leaves them in the squad, on loan.
- Unlock: squads unlock the first week the company reaches the Office Floor or 8 staff, recorded as `unlocks.squads = week`. Actions check that key, not the current headcount, so squads stay unlocked if headcount drops.
- Postings are `project`, `maintenance` or `support`, plus `idle` for a benched squad. Other assignments (sales, marketing, security, oversight) stay per person; a member on one of those is on loan.
- After a squad's project ships a new product with `afterLaunch: 'upkeep'`: the crew is the squad's engineers ranked by `personKnowHow` (general, not per product), taken in order until their maintenance capacity covers the new product's maintenance need under the ordinary maintenance rule, and at least one. The crew goes to maintenance. The rest are benched: posting `{ type: 'idle', targetId: null }`, `benchUntil = week + B.squadBenchWeeks` (2). When that week arrives, benched members go back to their default work and the squad's posting becomes `maintenance`. With `afterLaunch: 'maintenance'` everyone goes to maintenance, as for people outside squads. Under `'upkeep'`, an update, migration or other project that makes no new product gets no crew: the whole squad is benched.
- If a squad's posted project is cancelled, the squad is benched the same way, with no crew.
- `crewIds` are members left on a product's maintenance after a launch. `postSquad` skips them (reason 'On maintenance crew'), and they count as working the squad's posting for cohesion. A member leaves the crew when assigned elsewhere by hand, when the squad is posted to maintenance, when their product is retired, when they're removed from the squad or it's disbanded, or when they leave the company. A crew member is shown as "on upkeep", never "on loan": the on-loan rule applies only to members outside `crewIds`. Old saves load `crewIds: []`.
- Cohesion starts at 0 when a squad forms and rises by `1 / B.squadCohesionWeeks` (12) each week that at least half its members work its posting, up to 1. Anyone joining or leaving halves it.
- Cohesion multiplies output: a member working the squad's posting gets `output * (1 + cohesion * B.squadCohesionOutput)` (0.05). On-loan and benched members get nothing.
- Advisor topic `squadIdle:<squadId>` (people lead): a squad with members on an idle posting for `B.squadIdleWeeks` (2) or more, not counting a post-launch bench, which has its own timer. Severity 1. Options: post it to a project, or post it to maintenance, each with target `{ panel: 'squads', arg: squadId }`. The debt advisor's maintenance option names an idle squad when there is one.
- A departure removes the person from their squad and clears `leadId` if it was them. An emptied squad stays until disbanded.
- Suggested names come from `SQUAD_NAMES` in `src/data/squads.js`.
- Old saves load with `squads: []`.

Actions:

```
{ type: 'createSquad', name, memberIds }        // -> { ok, squadId }; name 1..20 characters, trimmed; 1..8 members; joining moves a person out of their old squad
{ type: 'renameSquad', squadId, name }
{ type: 'disbandSquad', squadId }                 // members keep their current work
{ type: 'setSquadMembers', squadId, memberIds }   // replaces the members, same rules as createSquad
{ type: 'setSquadLead', squadId, staffId }        // staffId null clears it; must be a member
{ type: 'postSquad', squadId, posting: { type, targetId }, exclude? }   // -> { ok, placed: [staffId], skipped: [{ staffId, reason }] }; exclude: optional [staffId], members the player left off: they keep their work and are skipped with reason 'Left off'; ids not in the squad are ignored; a non-array is refused ('Bad exclude list'); ok false with the first reason when nobody can be placed; clears benchUntil
{ type: 'setSquadAfterLaunch', squadId, mode }    // 'upkeep' | 'maintenance'
```

Refusal reasons include 'Squads unlock with the Office Floor or 8 people', 'Up to 6 squads', 'Name the squad', 'A squad has 1 to 8 people', 'No such staff member' and 'Not in this squad'.

Events:

```
{ type: 'squadFreed', squadId, productId, crewIds }   // a squad's project finished: crewIds stay on maintenance, the rest are benched; an update or migration sends its product's id with empty crewIds; productId null (and crewIds empty) for a project with no product (refactor, craft, research, cancelled)
{ type: 'squadBenchEnded', squadId }                  // the bench ran out and benched members went back to their default work
```

### A squad's lead hands out work (#3458)

The lead gives free members their next job, and their level decides how well. The rules, tables and wording are the designer's, on #3458, and every number is in `B.squadLeads`. The whole feature sits behind `B.squadLeads.enabled`. While that is false, none of the fields below are set, no event below is sent, `giveToLead` is refused, both exports return null, and a seeded game matches one without the feature. It isn't made to run together with `B.pace.enabled`. A squad without a lead works as described above, with the switch on too.

```js
squad.waiting = [{ staffId, since /*week*/ }]   // free members the lead hasn't placed yet; [] without a lead
squad.moves = [{ week, staffId, assignment }]   // what the lead handed out, newest last, at most B.squadLeads.movesKept
p.placedBy = null | 'player' | 'lead'           // who decides about the job they are on; null for a usual job, outside a squad, and in a squad that never had a lead; 'player' is kept while a squad is between two leads

{ type: 'giveToLead', squadId, staffIds /*or null for everybody placed by hand*/ }   // refusals: 'This squad has no lead' | 'You placed nobody there'

{ type: 'leadGaveWork', squadId, staffId, assignment }   // no toast
{ type: 'squadMemberWaiting', squadId, staffId }         // once per wait, at 4 weeks
{ type: 'squadLeadLost', squadId }                       // the lead left the company or the squad

// pure exports from src/sim/index.js; they work while paused and draw no game randomness
leadInfo(state, squadId) -> null | { staffId, good /*0 to 1*/, word /*'weak' | 'okay' | 'good'*/, ownWork /*share of their own work they still do*/,
  waiting: [{ staffId, weeks }], tired: [staffId], byHand: [staffId] /*placed by the player on a job that is never done*/, 
  noWork: null | { since /*week*/, staffIds } }   // null without a lead
leadPreview(state, squadId, staffId) -> { good, word, ownWork, worse }   // before choosing a lead; worse as in bigTrainingPreview
```

- **Level is all that makes a good lead.** There is no other number, and UI shows the word, not `good`.
- **A lead hands out only work the player has started,** and only work: never a new product, an update, a campaign, a hire, time off or training. With `B.squadLeads.care.enabled` on, a lead may also give a hard problem to a senior who is coasting (only seniors can take one, as when the player gives it), isn't on a project and wasn't placed by the player, and takes them off it again above `care.until` Meaning. It is a move like any other, and the lead only takes back a hard problem they gave. With it off, a lead never gives one. A lead never adds people to an update that already has somebody. While engineering is automated, an update that nobody is on doesn't count as work for a lead: the agents build it.
- **The player always wins.** `assign`, and `postSquad` for each member it placed, set `placedBy` to 'player' while the squad has a lead, and the lead leaves them alone. A project ends that by itself when it is done. A job that is never done keeps it until `giveToLead`, which sets 'lead' and changes nobody's job.
- **Choosing a lead:** a squad's first lead gets every member, whatever job they have. When another lead follows, also after a gap, the player's placements stay. Somebody who joins the squad belongs to the lead, and somebody who leaves loses the mark.
- **With a lead, nobody is benched.** `benchUntil` stays null, `crewIds` stays empty, `afterLaunch` is kept but does nothing, and neither `squadFreed` nor `squadBenchEnded` is sent. The advisor topic `squadIdle` doesn't come up either.
- **Members may do different jobs.** `posting` is what most of them do. Only somebody the player placed by hand on another job is "on loan". Cohesion counts for those on the posting, as above.
- **"Nothing to do" leaves the list** for members of a squad with a lead, until somebody has waited 4 weeks. Then it returns with the reason, naming the lead. Weeks without any work a member could do don't count as waiting. After 4 such weeks the list gets one row for the whole squad, saying that it has no work left, and its button opens the squad's card.
- **How long somebody still has to wait stays inside sim.** UI shows only how long it has been.
- **The card shows every move the same way,** good or bad, so the player judges the lead. When `noWork` is set it says that the squad has no work left and that the player can start something.
- **UI never hides a cost.** Before somebody becomes a lead, the work they'd lose and every line of `worse` stand above the button.
- **While the lead is away or burnt out,** nobody hands out work, and members who finish wait.
- **Older saves:** a lead who is already set takes over in the first week, members keep their jobs, `placedBy` is null for all of them, and both lists start empty.

## Incidents (#830)

An outage explains itself while it runs and closes with a summary; the postmortem choice comes at the end.

```
state.outage = null | { productId, kind, severity, weeks, unrecoverable,
                        responderIds: [staffId],   // up to B.fixersCounted: the engineers and founders the fix relies on, the same ranking fixCapacity uses; refreshed weekly (someone away or gone is replaced)
                        etaWeeks,                  // weeks left at the current fix capacity; null while unrecoverable
                        cost: { cash, brand, customers },   // running totals since the incident: its cash and brand hit plus customers lost to outage churn
                        cause,                     // short plain words, e.g. 'credential stuffing got past a security posture of 42'
                        misread }                  // true when the NOC's agents read the alert as routine (see NOC)
```

- Responders leave their work while the outage lasts: their project or maintenance output is skipped. Their assignment isn't changed, so they return on the all-clear with nothing to reassign. ui and render show them as responding.
- Old saves: an outage without these fields loads with `responderIds: []`, `etaWeeks: null`, zero costs and `cause: ''`.

```
{ type: 'incidentResolved', productId, kind, severity, wentDown /*bool*/, weeks, cost: { cash, brand, customers }, responderIds, helped: [text], hurt: [text] }
```

- Fires when an outage clears, or in the same week for a severity 4 or 5 incident that takes nothing down (a breach, a phishing hit). Caught incidents never fire it.
- `wentDown` is false when this incident took nothing down itself, including one that hits while another outage is already open. `weeks` is 0 then, and also for an outage fixed in its first week, so ui says "back up" and how long only when `wentDown` is true, and calls 0 weeks "within the week".
- `helped` and `hurt` are short plain lines, e.g. 'Priya caught it early', 'Messy code (34) made this 1.9x harder to fix'.
- The postmortem, by kind:
  - Agent kinds: the SEV decision (same eventIds, `INCIDENT_EVENT[kind]`) is raised from `incidentResolved` instead of at the alarm, with `vars` carrying `incidentKind`, `incidentSeverity`, `incidentDown`, `incidentWeeks`, `incidentCost`, `incidentResponders`, `incidentHelped` and `incidentHurt` (the event's kind, severity, wentDown, weeks, cost, responderIds, helped and hurt; a decision saved without the first three shows neither the severity nor "back up"), so the summary and the write-up's responders survive a save and reload while the decision is pending. It keeps its first two choices, drops "Publish a public postmortem", and adds the two below.
  - Security kinds: the decision stays at the alarm, since its choices respond to the attack (pay the ransom, restore from backups). The resolution card offers only the two below, as a small follow-up decision (`incident_postmortem`), whose `vars` carry the same keys.
  - "Write it up properly": responders respond `B.postmortemWeeks` (1) more week, tech debt -`B.postmortemDebt` (5), each responder gains `B.postmortemXp` xp, and each loses `B.postmortemMeaning` meaning unless Blameless Postmortems is on.
  - "Patch and move on": tech debt +`B.patchDebt` (3).

## NOC (#342)

A network operations centre the company grows out of Ops, with a one-off bet on who watches it.

```
ITEMS.noc = { id: 'noc', kind: 'shop', minStage: 0, costs: [c1, c2, c3], effects: [{ nocCatch, outageFix } x3],
              footprint: { w: 3, h: 1 }, frontFrom: 2, requires: 'ops', unique: true, levelStage: [0, 1, 2] }
state.ops.noc: null | 'humans' | 'agents'   // null until noc_bet is answered, and in old saves
state.ops.nocSince: null | week             // week the mode was last set; null in old saves
```

- New item field `levelStage`, usable on any item: level N needs `officeStage >= levelStage[N - 1]`; absent means no limit. `unique: true` means one copy per office and replaces the shop cap for that item, so the refusal is 'You already have one' instead of 'You already have two'. The existing `requires` field gains the value `'ops'` (needs `unlocks.ops`, refused as 'Needs Ops and Security'). `upgradeItem` gains the refusal 'Needs a bigger office'. `outage.misread` loads as false in old saves.
- Looks by level: 1 a pager and a TV on a cart; 2 a darkened corner with a screen wall and a curved desk; 3 a full operations floor wall.
- Effects, through itemBonus: `outageFix` multiplies outage fix capacity (the key research already uses), so outages end sooner and are less often unrecoverable. `nocCatch` is a chance to catch a breach from a cyber attack early (without a NOC a breach is never caught), cutting its damage like any caught incident; from the Agents era it also adds to the agent-incident catch chance, even with nobody overseeing. `nocCatch` goes through itemBonus, so `B.itemBonusCap` clamps it as well as `B.catchMax`. Catch and misread rolls come from their own stream derived from seed, week and incident count, so a company without a NOC plays exactly as before.
- Mode `null` or `'humans'`: the `nocCatch` bonus scales by `min(1, n / B.nocCrew)`, where n counts staff on the `security` assignment and not away (as `onSecurity` counts them); no misreads. Mode `'agents'`: the `nocCatch` bonus times `B.nocAgentCatch`, no staff needed, and every incident rolls `B.nocMisreadChance`: on a hit it lands uncaught at severity +1 (max 5) with `misread: true`. A misread outage's `cause` says so in plain words, `incidentResolved.hurt` names it, and pagerbot posts it in Yak.
- Decision `noc_bet`: raised once, from the Agents era on, whenever a `noc` at level 2 or higher exists (placed, upgraded, or already there when the era arrives). It waits in the usual decision queue while another decision is pending. Choices: 'Let the agents watch' (`ops.noc = 'agents'`), 'Keep humans on the glass' (`ops.noc = 'humans'`).

```
{ type: 'setNocMode', mode }   // 'humans' | 'agents'; refusals: 'No NOC', 'Not yet' (before noc_bet), 'Already set', 'Too soon' (under B.nocSwitchWeeks since ops.nocSince)
```

- Render reads existing state, no new fields: a live outage or incident means red alert; a quiet week can show someone dozing at the NOC; weeks since the last `incidentLog` entry drive a "days since last incident" sign; `ops.noc === 'agents'` puts agent logs on the screens.

## Office robot (#178)

A buyable coffee robot from the Agents era. It lifts morale a little, breaks now and then, and draws resentment as the company automates. Resentment never touches output or quitting.

```
ITEMS.office_robot = { id: 'office_robot', kind: 'shop', unique: true, costs: [c1, c2, c3], effects: [...] }   // era-gated like other Agents-era shop items; 1x1 dock footprint, the robot itself roams (render)
state.robot = null | {
  status: 'ok' | 'broken',
  cause: null | 'spin' | 'stuck' | 'emptyDesk' | 'cone' | 'decaf' | 'unplug',
  since,                     // week it broke, or null
  breakdowns, sabotages,     // counts
  calmUntil,                 // no sabotage before this week, or null
  googly,                    // bool: googly eyes stuck on for good
}
```

- `state.robot` is null until the item is placed, and loads as null in old saves.
- Effects go through itemBonus (staminaRecovery, which players read as "energy recovery", as they read staminaDrain as "energy drain", and meaningRecovery; L2 also scales Potted Plant adjacency by `B.robot.plantBoost`), count toward `B.itemBonusCap`, and pay nothing while `status === 'broken'`. Every number lives in `B.robot`.
- Breakdowns: `B.robot.breakChance` a week (x`l3BreakMult` at level 3), one at a time. The next week a fixer slaps it back to `'ok'`. Someone who has fixed it twice earns the `percussive` trait (Percussive Maintenance; the count lives in `flags`), and a fixer with it fixes it the same week. It is never rolled on hire, so hiring plays exactly as before. A breakdown never pauses the clock.
- Resentment follows the automation share (the mean automation level the Automation panel shows). From `B.robot.grumbleFrom`, people with `automationExposure >= 0.5` get no meaningRecovery from the robot. From `B.robot.sabotageFrom`, sabotage causes a breakdown with a chance scaled by the share, never while `week < calmUntil`, and halved for good by googly eyes.
- The first sabotage raises the one-time decision `robot_kicked` through `raiseDecision`: a blameless meeting sets `calmUntil = week + B.robot.calmWeeks`, googly eyes sets `googly`, or let it go. The Waffle Party and music night also set `calmUntil`.
- The robot draws from its own stream (seed, week, a salt), so a company without one plays exactly as before.

Events:
```
{ type: 'robot', kind: 'breakdown', cause, staffId, deskStaffId }   // staffId: the saboteur, for staging only and never named in text; deskStaffId: whose desk for 'emptyDesk'; both null otherwise
{ type: 'robot', kind: 'fixed', fixerId, sameWeek }
```

- Props: `robot_note` while grumbling, `googly_eyes` for good once chosen, `traffic_cone` during a cone breakdown.
- No new actions: buying, upgrading and moving use the existing item actions.

## Inbox (#17)

Letters from outside the company: popups stay for big or staged moments, Yak for the team talking, mail for the outside world. Mail never pauses the clock and never opens a popup. The whole feature sits behind `B.mail.enabled`.

```js
state.mail = [Mail]   // newest first; at most B.mail.kept in all, oldest dropped first; mail with an open choice is never dropped
Mail = {
  id,            // 'm12', from its own sequence (state.flags.mailSeq)
  kind,          // template id in src/data/mail.js, or the event id for an event delivered as mail
  week,          // arrived
  from: { name, org, staffId },   // org null for a person; staffId set when the sender is one of ours
  to,            // display string, e.g. 'everyone@{company}' for the reply-all thread
  category,      // 'applicant'|'partner'|'customer'|'vendor'|'recruiter'|'investor'|'invite'|'legal'|'rival'|'staff'|'spam'; an event delivered as mail takes the category its sender fits
  subject, body, // plain text, paragraphs split on a blank line; era-gated copy
  important,     // legal, investor, anything with a deadline
  threadId, inReplyTo,
  read: null | week,
  expiresWeek: null | week,   // mail with options resolves as ignored when state.week reaches it, unless shownWeek is set under B.pacing.shownExpiry
  shownWeek: null | week,     // set when readMail first opens it
  options: [{ label, hint, available, reason, opens? }],   // 0 to 3; [] for plain mail; hint states effects, as decision choices do
  resolved: null | { choice, week, replyText },   // choice null when ignored (expired or archived)
  archived,      // bool
  subjectId: null | staffId,
}
```

### Events: Inbox

```js
{ type: 'mail', mailId, week }            // arrived
{ type: 'mailResolved', mailId, choice }  // choice: index, or null when ignored
```

### Actions: Inbox

```js
{ type: 'readMail', mailId }              // idempotent; the only thing that sets `read`; refusal: 'No such mail'
{ type: 'answerMail', mailId, choice }    // refusals: 'No such mail' | 'Already answered' | 'That has gone quiet' | 'Invalid choice' | the option's own reason
{ type: 'archiveMail', mailId }           // refusal: 'No such mail'; archiving archived mail is a no-op; archiving mail with an open choice resolves it as ignored
```

- All three work while paused, like `answerPrompt`. An option's `opens` is acted on by ui after a successful answer, as for prompts.
- Ignored mail: template mail takes its stated small consequence, never a departure. An event delivered as mail takes its mildest choice, under the same rule as an event delivered as a prompt (no penalty, no grant).
- Events delivered as mail: `alumni_referral`, `blockchain_pitch`, `vendor_new_version`, `app_store_rejection` (choices); `vendor_price_hike`, `analyst_report`, `vendor_outage`, `bootcamp_grads` (no choices). They keep their place in the decision cadence. Nothing staged is delivered as mail.
- A no-choice event delivered as mail applies its effects on arrival, read or not, and raises no toast. A choice event's `grant` and `leaves` apply when it is answered, or with its default choice when ignored, as for prompts.
- Spam is inert: no options. Folders (Inbox, Spam, Done) and the unread badge are derived by ui; spam never counts toward the badge.
- At most one ambient mail arrives a week, and at most `B.mail.actionOpen` mails with an open choice exist at once; the reply-all thread's open mail counts toward that. The thread's own follow-ups (a reply or two a week, for at most a few weeks) are outside the one-a-week limit.
- A chat event may carry `mailId`, and a prompt option may use `opens: { panel: 'mail', arg: mailId }`.
- Mail randomness comes from its own stream (seed, week, `mailSeq`), so with `B.mail.enabled` false a seeded game matches one without the feature.
- Old saves load with `mail = []` and `flags.mailSeq = 0`.

## Boombox (#139)

A placeable radio. The station is flavour: the effect is the same whatever plays. The whole feature sits behind `B.boombox.enabled`.

- Item `boombox`: furniture, 1x1, unique. Effect: adjacency `{ radius: B.boombox.radius, key: 'meaningRecovery', value: B.boombox.meaning }`. itemBonus skips it while `state.radio.on` is false, and it counts toward `B.itemBonusCap` like any item. Render may show an HQ variant by office stage; the sim item is the same.
- Stations live in `src/data/stations.js` as `STATIONS`: ids `lofi`, `synth88`, `polka`, `bossa`, `elevator`, `funk`, each with a display name. Audio keys its station beds to these ids.

```js
state.radio = { on, station }   // on: bool; station: a STATIONS id or null
person.taste                    // a STATIONS id
```

- Placing the boombox sets `radio = { on: true, station: station ?? 'lofi' }`; selling it sets `on: false` and keeps `station`; moving it leaves `radio` alone.
- `person.taste` is derived from the game seed and the person's id, with no draw from the main stream. It is set at hire; old saves derive it on load.
- Old saves load with `radio = { on: false, station: null }`.

### Actions: Boombox

```js
{ type: 'setRadio', on?, station? }   // works while paused; refusals: 'No boombox' | 'Unknown station' | 'Nothing to change' (neither field)
// a station given while off is stored and the radio stays off unless on: true is also given
```

### Events: Boombox

```js
{ type: 'radio', on, station, by }               // the radio changed; by: null for the player, or a staffId when the sim's rare station-swap event changes it (that event changes only the station, never on or off)
{ type: 'radioTaste', staffId, station, verdict } // verdict: 'like' | 'dislike'; at most one per B.boombox.tasteGapWeeks; comes with a Yak line or speech bubble
```

- Taste reactions and the occasional argument carry no stat penalty either way.
- A music night overrides the radio in audio while it runs; the sim state is unchanged.
- Boombox randomness comes from its own stream, so with `B.boombox.enabled` false a seeded game matches one without the feature.

## Water cooler (#1640)

Where people trade what they know. The Espresso Machine is the Energy item; the cooler helps people learn from the most experienced person nearby.

- Item `water_cooler` replaces `coffee_corner`: furniture, 2x1, price `B.cooler.price`. It inherits the corner's placement data (outdoor permission and the clear row in front), so migrated offices stay legal. Effect: adjacency `{ radius: B.cooler.radius, key: 'knowledgeShare', value: B.cooler.share }`.
- Saves: `normalize()` turns a placed `coffee_corner` into a `water_cooler` on load, keeping position, rotation and level, with no SAVE_VERSION change. The id `coffee_corner` no longer exists after load.
- `knowledgeShare`, applied weekly: each placed cooler has its own crowd, the human staff whose desks are within its radius, excluding agents, remote staff and anyone away. A crowd of 2 or more gives each member xp, `share × (the crowd's highest level − their own)`, at most `B.cooler.maxGain` a week. A desk in reach of two coolers counts once, in the crowd with the higher top. The effect sits outside `B.itemBonusCap` and pays nothing while the cooler is broken.
- When a cooler lifts someone by at least `B.cooler.notifyGain` in a week, at most once per cooler per `B.cooler.notifyWeeks`, the sim emits a toast with topic `'shared'`: `subjectId` is the person in that crowd with the largest gain that week (on a tie, whoever comes first in `state.staff`), `short` is 'Context shared', tone `good`, and the text names them and the crowd's top expert. ui shows it as a desk bubble, or a toast if no bubble claims it.

## Office fridge (#3018)

Dinner for whoever stays late. It only matters while Crunch Mode is on; without it, the fridge is there for its looks and its jokes.

- Item `fridge`: furniture, 1x1, `unique` (a second one is refused with 'You already have one'), from the first office on, sold in every era, `frontFrom: 1`, price `B.fridge.price`, one level.
- Effect `crunchStrain`, through itemBonus: Crunch Mode's extra tiredness (`B.crunchStrain`) is multiplied by 1 + its value, for the whole company. `B.fridge.crunchStrain` is negative. Ordinary work, outages and the Meaning that Crunch Mode costs don't change.
- The sign on the door follows `state.flags.talk.jokes.joke_fridge_sign.step`: 0 before the first part (the door is bare), 1 put up, 2 has a footnote, 3 has a changelog, 4 taken down. When a company doesn't carry the joke, the entry is missing and the door shows the first sign all the time. Render reads it and keeps no copy.
- Jokes and small talk that mention the fridge play only while the company owns one. If it's sold halfway through the sign's story, the step stays where it is and the next part waits for a new fridge. Without one, people can talk about not having one.
- Saves: nothing to migrate.

## AI job interviews (#670)

An Agents-era hiring policy: an AI interviewer screens candidates. Cheaper and faster, with wider-spread candidates, and some candidates game it with their own AI. The whole feature sits behind `B.aiInterviews.enabled`.

- Policy `ai_interviews`, unlocked in the Agents era. While on: hiring costs and the candidate refresh interval follow `B.aiInterviews`, candidates' skills spread wider, and a share of candidates carry inflated listed skills. Turning it on costs team meaning once.
- Every hire made under the policy costs a little brand. A hire whose interview was gamed also shows its real skills `B.aiInterviews.revealWeeks` after hire.
- Policy state lives in `flags`: `aiPolish`, `aiSeq`, `aiCalibrated`, `aiInterviewHires`. The one field outside `flags` is a candidate's `watched` (below).

### Events: AI interviews

```js
{ type: 'aiInterview', candidateId, staffId, staged }  // a hire made under the policy, in the same tick as its hire event; staged: render plays the interview moment for this hire
{ type: 'interviewReveal', staffId, drop }             // a gamed hire's real skills show; drop: how far the listed skills fall
{ type: 'aiHireExposed', staffId }                     // the planted incident fires for a hired AI
```

- An exposed AI leaves the company: the same tick emits `resign` with `fired: false, reason: 'exposed'`, so render and audio play the usual exit. An exposure does not count in `stats.resignations`.

- Decision `ai_interview_loop` ("our AI and their AI have been interviewing each other for 40 minutes") is raised through the usual decision system, rarely, while the policy is on.
- AI-interview randomness comes from its own stream, so with `B.aiInterviews.enabled` false a seeded game matches one without the feature.

### Watching an interview

- Decision `ai_interview_watch`, about one candidate, with `vars: { candidateId, tells: [], decoy, lines: [{ who, text }] }`. Unlike other decisions' `vars`, ui and render must read these: `tells` and `decoy` drive render's interview feed, and `lines` is the transcript ui shows in order, which `askFollowUp` extends while the card is open. Whether the candidate is an AI lives in `flags`, never in the card. It arrives on its own once, at the first candidate refresh after the policy turns on; after that the player opens it from a candidate.
- A candidate carries `watched` (missing means false).
- Watching pays nothing by itself: only the choice does. Catching an AI and rejecting a person move brand and meaning; hiring an AI plants an incident `B.aiInterviews.exposeWeeks` (a range) later that never ends the game.
- The Hire choice refuses with the usual hiring reasons (no desk, not enough cash, or the candidate gone after a refresh), shown on the choice as `available: false`.

```js
{ type: 'watchInterview', candidateId }   // works while paused; refusals: 'AI interviews are off' | 'No such candidate' | 'Already watched' | 'Finish the open decision first' | 'Not right now' (a safeguard when the decision system declines the card; not expected in normal play)
{ type: 'askFollowUp' }                   // works while paused; once per open interview, adds a line to vars.lines; refusals: 'No interview open' | 'Already asked'
```

- A player-opened `ai_interview_watch` skips the usual gap between decisions.
- Switching the policy off leaves an open watch card to be answered as normal; no new card opens while it is off.

## Attention queue (#1639)

Behind `B.pacing.askQueue`. With it off, decisions, Yak prompts and mail open as before. With it on, the sim proposes and the presentation layer decides when the player sees something.

```js
state.asks: [{ id, kind, priority, week, expiresWeek, defaultChoice, ref, attackId, rush }]
  // kind: 'decision' | 'prompt' | 'letter'; priority: 'emergency' | 'normal' | 'low'
  // attackId: string | null, the same on an attack's own card and on the rescue card ('outage_unfixable') for the outage it caused; null on every other ask,
  //   the attack's postmortem included. An outage no attack caused gives its rescue card an id of its own
  // rush: true on an ask that is useless if it comes late ('outage_unfixable', and 'first_user_test' with `B.pacing.firstTest` on), else false
  // ref is sim-only (event id and subject, or mail template and context); ui and render read the other fields
```

- With the switch on, `raiseDecision`, `openEventPrompt`, staff Yak prompts (as low-priority asks) and actionable mail append a candidate to `asks` instead of opening it. Era, period and gate checks still apply, but the sim's week-based spacing and slot limits do not: the attention clock in `src/pacing.js` owns cadence, in real seconds.
- Order: by priority (emergency, then normal, then low; emergencies are `incident` and `cyber` events unless marked `emergency: false` in their data (the postmortem is not one), plus any event or mail template marked `emergency: true`, which covers the cash-crisis `bridge_loan` and the legal `hearing_summons`; `app_store_rejection` is not one), and oldest first within a priority. Only the presentation layer opens an ask, one at a time.
- `expiresWeek` is the created week plus `B.attention.staleWeeks` for normal and low asks, and null for emergencies and for asks the player must answer. A candidate past it is dropped silently at the next week's tick, with no default and no `askExpired`: it no longer fits the game. Readers of `state.asks` ignore any ask past its `expiresWeek`.
- Bots present the head after `B.attention.botGapWeeks`, and emergencies at once. With `B.pacing.askExpiry` on, a waiting non-emergency ask expires after `B.attention.botExpiryWeeks`. Balance runs never depend on the wall clock.
- An emergency never expires, but one that no longer applies is dropped silently, with no default and no `askPresented`: `outage_unfixable` goes as soon as its outage ends or another product's takes its place, and at the next week's tick once someone on the team can fix it. If it was dropped unseen and the team can no longer fix that same outage, it is raised again.
- Saves without `asks` load with `asks: []`. An ask saved without `attackId` or `rush` loads them as null and false.

### Actions: Attention queue

```js
{ type: 'presentAsk', askId? }   // opens the head ask, or the named one, as pendingDecision, a Yak prompt or a letter; works while paused; refusals: 'No asks waiting' | 'No such ask' | 'Finish the open decision first'
{ type: 'expireAsk', askId }     // behind B.pacing.askExpiry: removes an ask that ran out while waiting; it was never seen, so nothing is chosen for the player (see "A question nobody saw"); refusals: 'Expiry is off' | 'No such ask' | 'Emergencies never expire' | 'This one needs an answer'
```

- The default is the event's own `defaultChoice`, else its entry in `src/data/ask-defaults.js`, else its choice with no effect. It applies only to something the player was shown and didn't answer; a prompt or letter takes its ignore outcome then, and the Yak line names what the team picked. It never costs more than answering cautiously.
- With `B.pacing.askExpiry` on, at most `B.attention.queueCap` everyday asks wait; emergencies, must-answer asks and dated questions don't count. When another arrives, the least pressing, oldest everyday one expires at once and emits `askExpired`. With it off, nothing expires: `expireAsk` refuses with 'Expiry is off', and the queue has no cap.
- An event the player must answer never expires by `expireAsk`, the cap, going stale or the bots' expiry, and does not count toward `queueCap`: its ask has `expiresWeek: null`, and `expireAsk` refuses it with 'This one needs an answer'. These are the era decisions, the CD-ROM choice of a 1990 start (`pre_cd_rom`), the VC offer, the acquisition offer, the mission tests, the company's mission, the moonshot pitch, the founders' last bet, the work policy, the moonshot's unveiling, the review of a four-day week (`four_day_week_review`) and, with `B.pacing.firstTest` on, the first user test (`first_user_test`), and an event with `firstAsk: 'untilSeen'` until the player has seen it once (see "A question the first time"). They wait behind emergencies and follow-ups and ahead of every other ask, at every speed, in the order they were raised. Above 1x, the ones with `opensEarly` go before the rest of them.

```js
opensEarly(ask) -> boolean   // pure export from src/sim/index.js: true for the must-answer asks that may open early above 1x (era decisions, the CD-ROM choice, the VC and acquisition offers, mission tests, the mission, the moonshot pitch and its unveiling, the last bet, the four-day-week review, and the first user test with `B.pacing.firstTest` on), false for the work policy and every other ask
```

- Above 1x, the attention clock may open an ask with `opensEarly` after the 1x gap, and the next everyday ask makes up the time. An ask with `opensEarly` also skips the watching-stretch hold. The other must-answer asks come after those: they wait for the normal gap plus any time owed, and that hold applies to them.
- **Dated questions:** an event with `dated: true` in its data is only worth asking around the time it is raised. Its ask waits behind emergencies, follow-ups and the must-answer asks, and ahead of every other ask, whatever its own priority, in the order they were raised.

```js
isDated(ask) -> boolean   // pure export from src/sim/index.js: true for an ask whose event has `dated: true`, false for a prompt or letter with no such event; read by the attention clock, which ranks asks in the same order as the sim
```

  - It does not count toward `queueCap`, and the cap never pushes it out. It can still run out: through `expireAsk`, by going stale and by the bots' expiry, like an everyday ask. Unseen, it changes nothing.
  - It never opens early: above 1x it waits for the normal gap plus any time owed, and the watching-stretch hold applies to it.
  - The marked events are the ones the world brings on a date (`lockdown_start`, `rival_appears`, `rival_megaround`, `rival_merge`, `agent_bill`, `hearing_report`, `moonshot_checkin`, `dotcom_y2k_oncall`, `web2_recovery`) and the follow-ups to the player's own choices (`ai_first_review`, `ceo_support_fallout`).

### A question nobody saw (#2239)

- **Seen** means it was on screen: a decision once it is presented, a Yak prompt or letter once its `shownWeek` is set. An ask still in `state.asks` was never seen.
- A question that goes away unseen changes nothing, whether it ran out, was pushed out by the cap, went stale, or was a prompt or letter that reached `expiresWeek` unshown. No default, no ignore outcome and no Yak line. A letter the player archives without opening was their choice to ignore, so it keeps its ignore outcome. `askExpired` still fires for an ask that ran out or was pushed out, so a log can count it. An unseen prompt or letter that reaches `expiresWeek` sends `chatPromptResolved` or `mailResolved` with `choice: null`.
- Something shown and left unanswered still takes its default or its ignore outcome, with its Yak line.
- What the world does by itself still happens: a rival whose merger offer went unseen shuts down, the dot-com bust and the Y2K night shift arrive, and a moonshot lab the player already funded carries on at its weekly cost.
- **The moonshot's unveiling** waits for the player. Its weekly cost stops while it waits, and an extension runs from the answer.
- **Always a question:** an event with `alwaysCard: true` in its data reaches the player as a question whenever it is rolled. `B.askRates.cardChance` never settles it as a `quietEvent`. It waits in the queue like any everyday ask, so it can still run out unseen, and then it changes nothing. Only `incubator_house` has the mark. It is not a must-answer ask: those never run out.
- **Notices, never questions** (with `B.bigQuestions.enabled` on they are questions, see "Big questions (#3459)"): these four play as a `quietEvent` with an important Yak line. What each does is fixed, never picked from the event's choices, and its line says so:

| Notice | What happens | What the line tells the player |
|---|---|---|
| The agents' invoice (`agent_invoice`) | It is paid in full, never disputed | What was paid |
| The floor next door | Nothing is bought | It is empty, and they can buy it from the office menu |
| Companies for sale | Nothing is bought | They are for sale, and where to find them |
| The NOC (`noc_bet`) | `state.ops.noc` becomes 'humans', with `nocSince` null | Agents can watch it now, and the switch is in Ops |

- **A question the first time:** an event with `firstAsk` in its data goes to the player until they have seen it once in this company. After that the office settles it like any other event.

```js
firstAsk: 'always' | 'whenQuiet' | 'untilSeen'   // on an event in src/data
state.firstAsksSeen: [eventId]     // the marked events this company's player has seen, each once; "seen" as defined above
```

  - `'always'`: every roll is a question while the event is not in `firstAsksSeen`. `B.askRates.cardChance` doesn't settle it. If the same event is already waiting in `state.asks`, the roll does nothing.
  - `'whenQuiet'`: a question only when `state.asks` is empty and no decision is open. Otherwise that roll is settled as if the event had no mark, and the event stays unseen.
  - `'untilSeen'`: rolled like `'always'`, and the ask is a must-answer ask until the player has seen the event once: it has `expiresWeek: null`, nothing makes it run out, and it doesn't count toward `queueCap`. `opensEarly` is false for it, so above 1x it waits for the normal gap plus any time owed, and the watching-stretch hold applies to it. It opens even when its subject has left the company, as every ordinary question does. Once the event is in `firstAsksSeen`, its later asks are everyday ones. The marked events are the first question from whoever paid: `family_dinner` and `investor_growth_push`.
  - An `'always'` or `'whenQuiet'` ask waits in the queue like any everyday ask and can run out. An unseen marked event changes nothing, and it may be rolled again after `B.askRates.firstAskRetryWeeks`, or after its own cooldown if that is shorter. That holds for events that otherwise happen once a game, too.
  - Saves without `firstAsksSeen` load with `[]`, so each marked event is asked once more. In any save, a waiting ask for an `'untilSeen'` event the player hasn't seen loads with `expiresWeek: null`.
- **The office never takes anyone off a job.** When the office picks, in a `quietEvent` or as the default of a question left unanswered, it never picks a choice that changes the assignment of someone who isn't `idle`; hard problems count as jobs. An idle person may be moved. Pairing a junior with a mentor moves nobody, so the office can always pick it. When no such choice is left, it picks one that moves nobody. The player's own answer has no such limit. Time off isn't an assignment: a no-show or a sabbatical still happens, and the person goes back to what they were doing.
- **Always told:** three outcomes post an important Yak line: the result of an enterprise bid (`enterprise_rfp`), whoever chose to bid, with the reason when it is lost; a moonshot lab that carries on after its first check-in without the player's answer, with its weekly cost; and, in a 1990 start, ops reordering a product that sold out, with what it cost.
- Old saves: a waiting must-answer ask stops running out, a waiting notice plays as one, and a mission or work policy that was raised but never answered is raised again. A save with `flags.nocBetAsked` set and `ops.noc` null loads with `ops.noc` 'humans', so the switch works.
- Until they are answered, the company has no mission, and everyone works from the office.

### Shown prompts and letters

Behind `B.pacing.shownExpiry`. With it off, prompts and letters keep today's week expiry whether shown or not. With it on, a Yak prompt or letter's lifetime runs in game weeks only until the player sees it; once shown, it runs in real seconds: `B.attention.openExpiry` (120) seconds of running play.

```js
{ type: 'promptShown', promptId }        // ui dispatches when the prompt is on screen; sets the prompt's shownWeek; works while paused; refusals: 'No such prompt'
{ type: 'expireOpen', kind, id }         // kind: 'prompt' | 'letter'; the presentation clock dispatches after B.attention.openExpiry seconds of running play since it was shown; applies the ignore outcome; refusals: 'Expiry is off' (B.pacing.shownExpiry off) | 'No such prompt' | 'No such letter' | 'Already answered'
```

- With the switch on, `expiresWeek` applies only while `shownWeek` is null, and an unshown prompt or letter that reaches it goes away without effect. A shown one never expires by weeks: it closes when answered or through `expireOpen`.
- A letter is shown when `readMail` first opens it, which sets its `shownWeek`. A letter the queue presents counts as shown only once ui has opened it with `readMail`.
- Bots never dispatch `promptShown`, so balance runs keep the week-based expiry.
- Saves without `shownWeek` load with it null.

### Events: Attention queue

```js
{ type: 'askQueued', askId, kind, priority }
{ type: 'askExpired', askId, kind }
{ type: 'askPresented', askId, kind, priority, mailId, promptId, attackId, rush }   // presentAsk opened it; mailId set for a letter, promptId for a prompt, both null for a decision (it is pendingDecision). ui brings a presented letter or prompt in front of the player
{ type: 'quietEvent', eventId, subjectId, choice, stage }          // behind B.pacing.quietEvents: an event resolved with no card; choice is the index applied, or null for an event with no choices; stage is the resolved { prop, anchor, x, y, staffId } or null. Render stages the prop and plays any moment ambiently (subject to the moment cap); ui may show a bubble. One Yak line names what happened
```

### Drought rule (#2035)

Behind `B.pacing.droughtRule`. A long stretch with nothing to answer turns the next quiet event into a card.

```js
state.droughtPending: boolean   // saves without it load false
{ type: 'drought' }             // the attention clock dispatches it; sets droughtPending; works while paused; refusals: 'Drought rule is off' | 'Already pending'
```

- The attention clock in `src/pacing.js` counts seconds of running play since an ask was last presented. When that reaches `B.attention.drought` with no ask waiting and `droughtPending` unset, it dispatches `drought`. The count restarts on every `askPresented`.
- While `droughtPending` is set, the events system's next tick that can raise an event rolls one at once, without the weekly event chance, from the eligible events with choices (not those marked quiet). It raises it as a card (an ask with the queue on, directly with it off), and the flag clears at once. The usual holds (an open decision, a launch pause, the decision gap) still delay it; if no event qualifies, the flag stays set and the next week tries again. Events with no choices never fill a drought.
- Any `askPresented` also clears `droughtPending`, whether or not the drought produced that ask, so a card that arrives on its own ends the drought.
- The first ask after a stretch of at least `B.attention.drought` with no ask, whether the drought's card or a natural one, skips the attention clock's watching-stretch hold (the quiet run a normal ask needs late in a window); the decision gap and emergency order still apply.
- Bots never dispatch `drought`: the sim sets `droughtPending` itself after `B.attention.botDroughtWeeks` weeks with no ask presented, so balance runs never depend on the wall clock.

### Emergency spacing (#2035)

- The attention clock presents an emergency that follows another emergency only once part of the fast gap has passed since the earlier one was presented: `B.attention.emergencyGapShare` of it at 1x, and all of it at 2x and faster. Emergencies still go ahead of every other ask. Bots present emergencies at once, as before.
- **Follow-ups:** an ask opens `B.attention.followUpGap` seconds of running play after the last card closes, skipping the gap and the quiet run a normal ask needs, when either is true:
  - its `attackId` is set and equals the `attackId` of the last ask presented. The two count as one interruption, and the gap to the next ask runs from the second of them;
  - it is a `rush` ask, whatever was presented before it.
- A follow-up still waits while a card or panel is open, like any ask.
- **A launch that waits for its question (#2904):** while `awaitsFirstTest` is true, `first_user_test` opens `B.attention.launchBreath` seconds of running play after the last card or panel closes, instead of `followUpGap` and `panelBreath`.
- A follow-up opens ahead of every other waiting ask, whatever their priority or age: one from the same attack first, then a `rush` ask. So a rescue card can open before its own attack's card, which then follows it.
- **The scene first (#2613):** while the office shows an incident, no ask opens and none's waiting time runs. This holds from the step the incident happens in, so its cards never open ahead of its scene.
  - The scene counts as on while the spotlight is an `outage` one or render's `askHold()` is true: `askHold() -> boolean`, true while an incident is being shown or is about to be. Without render, or without a scene, asks open as above.
  - When the scene ends or is skipped, the attack's ask that arrived during it opens at once, with no gap and no quiet run, and ahead of a `rush` one. The `rush` ask follows as a follow-up, or opens at once when it is the only one. The scene and its asks count as one interruption.
  - A scene that lets the clock run holds asks for at most `sceneWait` seconds of running play, a setting of the attention clock; after that they open as above. An outage in its short version holds nothing.
  - No ask is lost: one that waits for the scene opens after it, whatever else delays the scene.
- The cyber attack roll skips any `cyber` event still inside its `cooldownWeeks`, so the same attack can't recur in a burst.

## Boxed economy (#2066)

A pre-internet boxed launch asks for its first order on the launch card itself, a sell-out shows in NEEDS YOU, and the gold master becomes a standing policy. designer's call is on #2066.

```js
{ type: 'launch', productId, boxed, orderPending, prevScore, scoreReason }   // prevScore and scoreReason: see the event list; boxed: the product sells from stock; orderPending: true when a boxed product has no stock and nothing ordered, so the launch card offers the order buttons
{ type: 'orderBatch', productId, units }             // units: one of B.preinternet.batches; refusals: 'No live boxed product' | 'Choose a listed batch size' | 'A batch is already on its way' | 'Not enough cash'
needsSignals(state).outOfStock: [productId]          // live boxed products that have had a delivery, now have no stock and no batch on the way, and last week had more demand than copies sold
policies: 'verify_masters'                           // "Verify every gold master": off by default; on, every boxed launch pays the verify cost and gets the verify effect; off, every launch ships on the deadline
```

- A boxed launch queues no first-order or gold-master card. The launch card shows one order button per `B.preinternet.batches` size, each dispatching `orderBatch`. If no batch is ordered within `B.preinternet.firstOrderWeeks`, the team orders the smallest batch and posts one Yak line saying so.
- While a product is in `outOfStock`, NEEDS YOU lists it right after runway, with the order buttons inline. If it stays out of stock with nothing ordered for `B.preinternet.soldOutWeeks`, the team orders the smallest batch and posts one Yak line saying so. No sold-out card is raised.
- `verify_masters` unlocks at a pre-internet company's first launch, alongside Marketing and with no unlock news line of its own, through `unlocks['policy.verify_masters']`; `setPolicy` turns it on and off.
- The customers goal counts installed boxed copies plus subscribers in every era; its text reads "copies in use" while the company is in the pre-internet era.
- Bots order through `orderBatch` and set `verify_masters` through `setPolicy`.
- Saves without the policy load with it off; a saved first-order or sold-out card is dropped on load, and the rules above take over.

## Who shipped a release (#3400)

After a launch the player can start the next product with the same people, and nobody from that crew counts as having nothing to do right away.

```js
state.flags.releaseCrew   // { [productId]: [staffId] }, saved: who shipped each product's latest release and has had no other work since; absent until the first release
B.needsYou.crewBreatherWeeks   // how many weeks after a release UI waits before it says that the crew has nothing to do
```

- Set when a new product launches or an update ships. Migrations and internal projects leave it alone. A person is only on the list of the last thing they shipped.
- Somebody stays on it while they are idle, away, on their role's usual job, or on a job the office's chores gave them (`B.pace.chores`). They drop out when they get any other job or a new project, or leave the company. A product with nobody left has no entry.
- It has no end date: `state.flags.releasedWeek[productId]` is the week of the release. The breather counts from there, and only for those on the list who are idle.
- Saves without the field load without one.

## Committed cash (#2154)

Cash a decision has already committed for a later week (a bridge loan's repayment, savings that arrive later) is visible before it lands, counts in the runway, and is announced when it lands.

```js
needsSignals(state).committed: [{ week, cash, label }]   // scheduled 'effects' entries with a top-level cash change, soonest first; cash is signed; label from the entry's note
needsSignals(state).runwayWeeks                          // whole weeks until cash, plus the weekly net, plus committed cash due by then, goes below zero; null while that never happens, and null while cash is already below zero (redWeeksLeft covers that)
{ type: 'toast', tone, text }                            // when a committed cash entry lands: tone 'bad' for an outflow, 'good' for an inflow; text "<label>: <signed amount>.", e.g. "Bridge loan repayment: -$72,000."
```

- The label is set in data as `note` on a `later` entry (`later: [{ inWeeks, note, effects }]`), and sim stores it as `payload.note` on the scheduled entry. An entry without a note is labelled "Scheduled payment" for an outflow or "Scheduled income" for an inflow. A note is a noun phrase with no tense ("Bridge loan repayment", "Hosting savings"), because the same label titles the pending row before the cash lands and the toast when it does.
- Every runway figure the UI shows (the Cash tile, NEEDS YOU) reads `runwayWeeks`; none recomputes it from cash and the weekly net.
- Delayed cash always sits at the top level of a `later` entry's effects. A `gamble` or other conditional inside a `later` entry carries no cash; an uncertain delayed amount is not allowed in data, so every delayed cash change is known in advance and announced.
- `committed` is the only view of `scheduled` the UI gets; other scheduled payloads stay hidden.
- The CFO advisor's runway uses the same calculation as `runwayWeeks`, so the two always agree. When committed cash shortened it, the advisor's line says "counting cash already committed".

## Earlier offices (#2574)

A new Classic company moves to its next office as soon as it can afford it. Every other start waits for the dates, and so does a company founded without the mark below.

```js
state.founding.earlyOffices   // true on a new Classic company and on a company taken over from one; absent otherwise
officeStage(state, index)     // OFFICE_STAGES[index] with this company's own upgradeCost and gate, or undefined past the last stage
```

- **The mark is set once,** when the company is founded. It never changes during a game, and loading never adds it: a save without it keeps the shared prices, dates and exit figure to its end, whether its company was founded or taken over.
- **What it changes:** the price and the needs of the Office Floor and the HQ (`early` on the stage in `src/data/office.js`), and `exitMrr`, which is `B.earlyOffices.exitMrrMult` times as high for going public and for selling alike. Rent, floor plans, desks, the HQ's expansion steps and the score stay as they are.
- **For readers:** a stage's price and needs come from `officeStage`, never from `OFFICE_STAGES`, and the exit figure comes from `exitMrr`. `officeGateReason` takes a stage index or an entry of `OFFICE_STAGES`, and answers with this company's own gate. It also takes any object with a `gate` (`officeStage`'s result, an HQ expansion step, a single need), and uses that gate as given. Everything else about a stage can still be read from `OFFICE_STAGES`.
- **A gate may have no `week`.** Then there is no date to show, and nothing says when the office becomes available.
- Only the sim reads `founding.earlyOffices`. UI and render never branch on it.
- Saves: nothing to migrate.

## What a choice does (#2248)

Every choice can show its effects as numbers before the player takes it.

```js
choiceEffects(state, source) -> [Part[]]   // pure export from src/sim/index.js; changes nothing and draws no game randomness. source: state.pendingDecision, a Yak prompt or a letter. One list per choice or option, in the same order; [] when there is nothing to show (UI keeps the hint)
Part = {
  key,        // 'cash' | 'brand' | 'strain' | 'teamMeaning' | 'output' | 'resign' | 'score' | 'followUp' | 'surprise' ...; UI may pick an icon by it
  label,      // plain name to show: 'Cash', 'Brand', 'Energy', 'Work speed'
  amount,     // signed number in the label's direction (a tiring choice is Energy -15), 0 when a full or empty meter leaves nothing to change, or null when there is none to show
  unit,       // 'cash' | 'cashPerWeek' | 'points' | 'pct' | 'count' | null; pct 10 means 10%
  direction,  // 'up' | 'down' | null, in the label's direction like amount
  vague,      // true: UI writes "hard to say" for the size, and amount is null
  who,        // 'company' | 'people' | 'product'
  whoIds,     // the staff or product ids it touches, each paying the full amount; [] for the company
  weeks,      // how long it lasts, or null when it is permanent or one-off
  inWeeks,    // 0 now, otherwise the weeks until it lands
  good,       // true | false | null: whether it helps the player
}
```

- `whoIds` holds the people the choice would touch if it were taken now: the whole team, a project's crew or one person. UI shows the amount over each of them while a choice is previewed.
- Amounts are what this company would pay or earn now (a ransom, a merger price), not a range from the data.
- A meter shows only the change it has room for: brand at 98 with +5 gives +2. At 100 the part has `amount` 0, `direction` says which way it would have gone and `good` is null, so UI can write "already full" or "already empty".
- A product's health is never shown as a number. Its part has `amount` and `unit` null, `vague` false, and a label that says it all: 'Breaks less often', 'Breaks more often' or 'Already never breaks'.
- A choice can have several parts with the same `key`: a team effect has one part per different amount, because each person has different room left, and a loan is cash now and cash later. UI adds up only the parts that land in the same week and last as long (`inWeeks` and `weeks` equal) and have an amount; the rest stay separate, each with its own week. Company parts (`whoIds` empty) simply add. For people, multiply each amount by the people in its `whoIds`, and divide by the size of the team for the average. UI never reads only the first part.
- A choice that gives away equity shows one `score` part: label 'Final score', unit 'pct' (selling a fifth of the company is -20).
- A gamble shows, in this order: its certain parts with numbers; one part with `direction: 'down'` and `vague` true for each of cash, people, a product, customers and the final score it can cost, whatever its hint says; and one `surprise` part with `vague` true for the rest. Each has `inWeeks` when it lands later. The odds are never shown.
- A delayed effect may be shown before the choice is taken. Cash and output show their number and week. Repairs show their week and a label without a number. Meaning, team meaning, brand, hype and customers show their direction and week, with `amount` null and `vague` true. A delayed effect that is only a chat line isn't shown. After the choice is taken, `scheduled` stays hidden as before, and `needsSignals.committed` is still its only view.
- A follow-up question is one `followUp` part with its week, without saying what it will ask. A follow-up that the hint only says may happen is marked in data and shows no part.
- Conditions the player can see are worked out for the company as it is now, so the parts show what would really happen. Anything that depends on a fact the game hasn't shown the player (whether a candidate is an AI, for example) is treated as a gamble, and never gives the fact away.
- The read answers for the moment it is called. A decision stops the clock, so once per card is enough; prompts and letters stay open for weeks, so UI reads again while one is open. It isn't cheap enough for every frame.
- A choice that only makes a joke returns `[]`: no numbers and no "hard to say".
- `hint` stays, and says in words what the numbers don't.

## What the office decided (#2239)

A list of what was decided for the player, so nothing that cost or gave something happens unsaid.

```js
state.officeLog: [{       // saved; oldest first, at most the newest B.officeLog.kept; [] for a new company and in a save without it
  id, week,
  by,                     // 'office' | 'ops'
  how,                    // 'settled': the player was never asked | 'unanswered': they saw the question and left it
  eventId, subjectId,     // subjectId: the staff or product id it was about; each null when there is none
  title, choice,          // what it was about and what was chosen, in the words the player would have read
  parts,                  // [Part], as in choiceEffects: what it cost or gave
}]
```

- **In it:** every `quietEvent` that cost or gave something, copies that ops ordered by itself, and a Yak question or a letter the player saw and left, small questions included.
- **Not in it:** a question that went away unseen, because it changes nothing; a letter the player archived, opened or not, because archiving is their own choice, even when ignoring it costs something; a choice that changed nothing; what the world does by itself; and what the player's own settings do.
- `parts` are worked out just before the choice is applied. A gamble's vague parts are replaced by what really changed at once in cash, pay and brand, because "hard to say" makes no sense afterwards.
- UI reads the list and never parses Yak for it. It shows the newest first, in one place in Company, and may link to the person or product. It doesn't announce entries: whatever is announced today stays as it is.
- There is no undo. What an ordinary action can change, the player changes where that action is.
- Recording an entry draws no game randomness, emits no event and changes no outcome.

## Big questions (#3459)

The big questions about money, people and chances always come to the player, less often each, and their prices grow with the company. The rules, tables and wording are the designer's, on #3459, and every number is in `B.bigQuestions`. The whole feature sits behind `B.bigQuestions.enabled`, and that does nothing unless `B.falling.enabled` and `B.squadLeads.enabled` are on too. "On" below means all three. While it is off, none of the fields below are set, `priceScale` returns 1, `questionPrice` returns the amount it was given, and a seeded game matches one without the feature. It isn't made to run together with `B.pace.enabled`.

```js
// in the data of an event or a mail template
big: 'money' | 'people' | 'chance'   // absent on a small one, and on one that keeps its own rules (attacks, eras, the mission and so on)
bigKind: string     // shared by questions that count as one kind; its own id when absent
rests: weeks        // how long the kind rests; B.bigQuestions.rests when absent
onceBig: true       // comes once a game, so it doesn't count toward the three that may wait

state.bigAsked = { [bigKind]: week }   // saved; {} for a new company
ask.big             // on state.asks: as in the data, or null
pendingDecision.big          // as in the data, or null
pendingDecision.priceScale   // the scale its amounts were worked out with; 1 on a question that doesn't scale
pendingDecision.from         // { name, org, staffId } as on a letter, for a question that is a letter with the switch off; null on every other
pendingDecision.choices[i].cost = null | { amount /*whole dollars, positive*/, incomeWeeks /*weeks of product income, or null without any*/ }   // what the choice certainly costs

// pure exports from src/sim/index.js; they work while paused and draw no game randomness
priceScale(state) -> number               // 1 or more, for a question that opened now
questionPrice(state, amount) -> dollars   // amount times priceScale, rounded to two digits that count; the amount itself while priceScale is 1
```

**Which questions, and how often**
- **A big question always reaches the player.** The office never settles it, `B.askRates.cardChance` doesn't apply to it, and it never plays as a `quietEvent`. Small ones stay as they are.
- **A kind that rests or already waits isn't drawn.** When the draw picks one, nothing happens that week, and nothing else takes its place. Its usual cooldown starts again, as if it had come up. A big one held back only because `B.bigQuestions.waiting` are waiting starts no cooldown.
- **The rest starts when the card opens:** `bigAsked[bigKind]` is that week. SaaSCon and the AI Summit are on the calendar, so for those two it is the ask's own `week`. A question that goes away unseen starts no rest.
- **At most `B.bigQuestions.waiting` big ones wait at a time.** While that many do, no new one is drawn. The ones with `onceBig` don't count, and neither do questions without `big`.
- **The four notices** (the agents' invoice, the floor next door, companies for sale, the NOC) are questions, with the choices in their data.

**Waiting**
- **A big ask has `expiresWeek: null`.** `expireAsk` refuses it with 'This one needs an answer', the bots' expiry leaves it alone, and it neither counts toward `queueCap` nor is pushed out by it.
- **Order:** emergencies, follow-ups and the must-answer asks as described under "Attention queue"; then companies for sale, SaaSCon and the Summit; then the other big ones; then everything else as today. The oldest goes first within each group. With this switch on, `askRank` gives the big questions their place, for the page's clock too.
- **Its turn:** a question that needs an answer and has waited `B.bigQuestions.turnAfter` weeks (26) goes ahead of all other waiting questions, emergencies included, oldest first, once the normal gap since the last question is over. Then emergencies go first again until that gap is over once more. It never goes ahead of a follow-up or a pressing or rush question. `askTurn(state, ask) -> boolean` says whether an ask has waited that long, and is false with the switch off. The clock asks it and doesn't count weeks itself.
- **`opensEarly` is false for it,** so it waits for the normal gap, and the watching-stretch hold applies.
- **It goes away unseen only when what it is about is gone:** the person has left, the product is retired or sold, the listing has ended, or its era has ended. Nothing is chosen then, and no `askExpired` is sent. If that happens while its card is open, the card closes in the same way, without an answer.
- **Companies for sale** comes up only while there is one the company can buy, with the cash and the desks. If there is none left when the card is due to open, the question goes away and starts no rest. The offer on an open card is for the company the card names: if that one is out of reach by then, the choice is refused with the reason, and no other company is bought.
- **The moonshot's check-ins** have no rest: each one asks and waits. While one waits the lab stands still and costs nothing, and the next comes 26 weeks after the answer.
- **`attentionSizes()` returns this feature's values** for `gap`, `gapFast`, `watchStretch` and `botGapWeeks`, and one more, `emergencyGap`: the fast gap that the spacing between emergencies is worked out from. While the switch is off it is absent, and `gapFast` serves for both. Whoever builds the attention clock reads `attentionSizes()`, never `B.attention`.

**Every big question is a card**
- It opens as `pendingDecision`, never as a Yak prompt or a letter, however small the rule under "How big a decision is" would make it. `askQueued` and `askPresented` say 'decision'.
- A question that is a letter with the switch off keeps the letter's text, and `from` names the sender. Its `eventId` is `mail:<template>`. No mail is added to `state.mail`.
- `recruiter_poach` is never sent. When it would be drawn, `poached_by_bigco` comes up instead, and the two are one kind.

**Prices**
- **The scale is fixed when the card opens.** Whatever the same answer pays or brings later uses it too, so it is saved with the scheduled entry and with a follow-up question.
- **Fixed amounts in a question the player gets are scaled,** what they pay and what they receive. Not scaled: the investor's offer, the bridge loan, the incubator, founding money, every price that grows by its own rule, small questions and the shop. The AI Summit costs the larger of today's price and `B.summitCost` times the scale, without the era's factor.
- **An exception covers the whole question,** every answer in it, and its `priceScale` is 1. `outage_unfixable`, `bridge_loan`, `family_checkin` and `pre_cd_rom` aren't scaled either. Whether an answer can be afforded is checked against the scaled price.
- **Product income** here is subscriptions plus box sales after the retailer's share and refunds, never below 0, as a monthly average over the last 13 weeks, or over the weeks a younger company has. `priceScale` and `cost.incomeWeeks` both use it.
- **No text names a fixed amount in a scaled question.** Texts and hints hold placeholders, and sim fills them in before the card opens.
- **UI shows `cost` on the choice:** the amount, and about how many weeks of income that is. It works out neither.
- **`choiceEffects` shows the scaled amounts.** Where a choice depends on something the player can see, the hint names it, such as how old the newest product is. Odds stay in words, as for every gamble.
- **Brand that doesn't fit becomes customers.** Each point above 100 gives every live product `B.bigQuestions.brandCustomers` more customers, once. It counts only for brand from the player's answer to a big question, a gamble's result and what the answer brings later included. `choiceEffects` shows it as a part with the label 'Customers' and unit 'pct', next to the brand part.

**Older saves**
- `bigAsked` starts from when the player last saw a kind, where the save knows it. Otherwise the kind isn't resting.
- Questions already waiting stay. A big one among them stops running out and gets its price when it opens. A card that is open keeps the prices it has, with `priceScale` 1, and a letter that is open ends as it does with the switch off.

## Sizes, causes and suggested jobs (#2248)

### How big a decision is

```js
pendingDecision.size               // 'company' | 'ordinary', worked out when the card opens
pendingDecision.choices[i].agree   // true: this choice changes the company, and UI marks it
chatPrompts[i].size                // 'small' for a small decision that opened as a prompt; null for an ordinary prompt
costlyChoices(state, decision) -> [boolean]   // pure export from src/sim/index.js, one per choice: true when its certain cost, now or later, is over half the cash in hand; false for a choice that isn't available
```

- UI never works a price out itself: on a card with no `agree`, it gives the price as the reason for the second press only on a choice that `costlyChoices` names.
- An open `pendingDecision` always stops the clock. A small decision never becomes one: it opens as a Yak prompt, its choices are the prompt's `options`, it keeps its `stage`, and it runs on the prompt timer. Unanswered, it takes its ask default.
- Opened from the queue, `askPresented` reports a small decision as `kind: 'prompt'` with its `promptId`, though `askQueued` said 'decision'.
- A decision with more than three choices is never small, because a prompt holds two or three. Neither is one where a choice moves more than 10% of the cash in hand, in or out: nobody should win or lose that much by not answering.
- `size` in the event's data overrides the rule, except for a price over half the cash in hand (below), which always wins. `agree` is false on every choice unless the event is 'company' by its data or by the rule. An event whose data sets 'company' also marks in data which of its choices ask.
- UI asks for the second press on every choice of a 'company' card, so one press always means the same thing on one card. `agree` still says which choices change the company: UI marks those.
- A choice changes the company when the company is still different a few years later and the player can't simply undo it. A choice that leaves things as they are never has `agree`.
- A choice whose certain cost is over half the cash in hand makes `size` 'company' too, without setting `agree`: a stray press must not spend half the cash, and nothing is marked.
- Both are saved with the open card or prompt. A save without them loads an open decision as `size: 'ordinary'` with `agree: false` on each choice, and a prompt with `size: null`.

### How often a product is broken

```js
brokenTime(state, product, health = product.health) -> { days, amount, often, words }   // pure export from src/sim/index.js
// days: whole days a week, 0 under one day
// amount: '3 days' | '8 hours' | 'now and then' | 'never'
// often: '3 days a week' | '8 hours a week' | 'now and then' | 'never'
// words: 'broken 3 days a week' | 'broken 8 hours a week' | 'never broken'; boxed: 'crashes 3 days a week' | 'crashes now and then' | 'never crashes'
```

- Players read this instead of `health` or `uptime`: no screen or text shows either as a number or by name.
- It leaves outages out, so UI checks for one first. Pass `health` to ask about another one: `brokenTime(state, p, p.baseHealth)` is how often it would crash after a patch.

### Why a product is failing

```js
productCauses(state, productId) -> [{ key, label, detail, urgent, cost, fix, helpers }]   // pure export from src/sim/index.js; at most 3, biggest first. When the biggest three would all be fixed by an update, the last place goes to the biggest other cause that can be fixed now
// detail: facts the game already shows ("Broken 3 days a week", "An update makes it feel newer", "Down for 2 weeks, 3 people on it"). urgent: an outage or an empty shelf, always first
// cost: { amount, per, kind } | null; what the cause costs the product now. null for an outage, whose cost so far is on state.outage, for an empty shelf that turned no buyer away this week, and for a boxed product's 'upTo' cause that would cost nothing in the next 52 weeks
//   amount: whole dollars above 0, rounded to two digits that count (850, 1200, 13000)
//   per: 'month' | 'week'
//   kind: 'upTo', an estimate | 'missed', the sales an empty shelf missed this week, counting only the buyers it turned away, always per week
// fix: 'staff' | 'update' | 'migrate' | 'order' | 'patch' | 'consultants' | null
//   patch: the mailPatch action, which puts a boxed product's health back; maintenance only stops it falling
//   consultants: the callConsultants action, for an outage nobody on the team can fix
//   null: nothing to start now, because it is already being dealt with (people on the outage, an update or migration under way, copies on order), because a boxed product has no installed customers to mail, or because no action changes it on a live product. For its vendor (trust or compliance), detail says so
// helpers: up to 4 [{ staffId, skill, value, seniority, energy, leaves, delay, stops }], freest first, never by skill; [] unless fix is 'staff'
//   skill, value: the skill the job uses and theirs in it, or both null for support, which no skill affects; UI shows seniority there
//   leaves: the assignment they'd drop, or null when idle
//   delay: whole weeks later the project they'd leave would ship, or null when there is no project or it can't be estimated
//   stops: true when nobody else is on that project, so it would stop
```

- Causes are ranked by the revenue each one costs. Nothing here draws game randomness.
- `cost` says what a cause costs, never what fixing it brings in: "costs up to $13K a month" for 'upTo', "missed about $900 of sales this week" for 'missed', and "under $100" below 100. UI never writes it as a gain.
- An online product's 'upTo' amount is worked out for settled sales, so it can be more than the product earns now, when it is new or small. UI then writes "could cost up to $15K a month once sales settle". It decides by the amount against the monthly income it shows for that product, never by the product's age.
- `per` matches the unit the product's income is shown in, so an amount can be read against it.
- For a boxed product, an 'upTo' amount is the average a week over the next 52 weeks, after the retailer's share: from the copies in use today, with and without the cause, as if the shelf stays stocked. UI says so: "costs up to $3.4K a week over the next year". A 'missed' amount is this week's alone.
- An 'upTo' amount is never more than that of an 'upTo' cause above it that has one. The order holds until a lower cause is clearly bigger, so sim sends the amount of the one above until then.
- The amounts overlap and add up to more than the product could earn. UI shows no total and marks no cause as the best to fix, and when two or more causes have an amount, a line under the list says "These overlap, so don't add them up."
- A boxed product that is worn and short of upkeep has two causes, one per fix: its health ('patch') and its upkeep ('staff').
- Everything a player reads calls this job maintenance. `upkeep` is only its name in ids and in this text.
- The read works from today's assignments, so a cause changes as soon as someone is sent, while the clock is stopped too.
- `helpers` is a short list, not a ranking. UI marks nobody as best, picks nobody in advance, and always offers a way to see everyone.
- A patch the company can't afford is still `'patch'`; the button gives the refusal reason.
- On a boxed product, short upkeep can be listed even at full health, because it is what wears the product down. An online product's upkeep cause goes away once its health is back.
- A burnt-out person (`Staff.mood` 'burnout') is offered only when nobody else can do the job, and UI writes "burnt out" on that row, because someone who burnt out on low Meaning can still have full Energy.
- The founder rival's pull is a cause of its own, named after it ("<rival> is taking customers"), with `fix: 'update'`. "Bigger rivals" covers only the big company in that market.

### Product owners (#2572)

The game picks a product's owner; no action sets it.

- At a launch and at each finished update, `ownerId` becomes the highest-level person on that project's team. On a tie, whoever joined the company first.
- An update that finishes with nobody left on its team keeps the owner it had.
- A won moonshot and an acquired product start with `ownerId: null`, until their first update.
- When the owner leaves the company, or the product is shut down, `ownerId` is null.
- An owner in a save from before this rule stays until that product's next update.
- Owning a product changes no numbers. When a product is shut down, the people who built it still lose Meaning.
- Render uses `ownerId` to pick who reacts to the product's news. UI shows the owner's name as text, and nothing where it is null.

### Why a launch scored what it did (#2814)

```js
scoreReason: { cause, effect, text }   // on the launch event, and on the product for the last version shipped
// cause: 'work' | 'bar' | 'category' | 'trend' | 'features' | 'polish' | 'reliability' | 'none'
//   work: the team's work; bar: reviewers expect more by now; a quality: too little or, on an update, enough of it at last; none: nothing stands out
// effect: 'helped' | 'hurt' | 'same'; 'same' only on an update that scored about as good as the version before
// text: a whole sentence without a full stop, at most 32 characters ("Category and approach click", "Weaker work than last time"). "Fit" is kept for the audience
```

- A new product names what helped it or held it back most. An update names what changed most since the version before, in the direction the score went, never a weakness that was already there. The limits and lines are the designer's, on #2814.
- UI and render show `text` as it is and never build a reason themselves. `cause` and `effect` are for an icon or a color.
- Every launch shows its score and this text in the office on the day: a new product on the banner over the crowd, an update in the bubble over the team. When a launch is filmed, the banner comes after the film.
- Reading it draws no game randomness, and it changes no score.

### Which launches get a card (#2777)

```js
launch.card: boolean                              // on the launch event: true when this launch deserves the card that stops the clock
product.launchNote: boolean                       // saved; true from a launch or update with card false until the player dismisses the note
{ type: 'dismissLaunchNote', productId }          // -> { ok: true }; clears it. Refused with 'No note for that product' when there is none
```

- `card` is true for the company's first product, the first one it launches in a category, a score of 9 or more or under 5, and a boxed product that waits for its first order (`orderPending`). An update never gets a card: its `card` is false, and it leaves a note.
- Only launches the player made count as "first": products that came with a company the player took over or bought don't, and they start without a note.
- The sim decides, so UI, the attention clock and the pacing tools all follow the same rule. It draws no game randomness.
- **The note stays until the player dismisses it,** at any speed and through a save and a load. It doesn't stop the clock and holds no question back. It goes when the product is shut down or sold.
- UI shows one note at a time, the newest by `release.week` (`launchedWeek` in a save without it), with the number of others waiting. Pressing it opens the full card.
- A product has one note at most: the next update's takes the place of the one before.
- **The quiet after it:** a new product's launch with `card` false starts the attention clock's quiet run, as the closing of a card does. An update's doesn't.

### What a launch and an update show (#3205)

The four stats the player watched grow stay visible on launch day, and an update shows what it changed. The numbers and the wording are the designer's, on #3205.

```js
product.release: null | {
  week, version, score,     // of the last launch or update
  stats,                    // { features, polish, reliability, novelty }: the points on that day, after everything the launch adds
  before,                   // null for a launch; for an update { score, stats, audienceFit }, as they were just before it
}
```

- **It is a record of the day and never changes afterwards.** `product.stats`, `score` and `audienceFit` can, so the launch card, the note and the product page read `release` for these figures. A card opened later, or after a load, says the same as on the day.
- It is set before the `launch` event goes out.
- **UI shows the points,** rounded to whole numbers, and works out the change from the rounded ones, so that the sum on the screen is right. It never shows a share for a stat, apart from the audience's own line.
- **A drop is shown as clearly as a rise.** Below 5% either way, the numbers stay but don't stand out.
- **A save without it** starts with the product's stats, score and version of that moment, `week` null and `before` null: the four stats show without a change until the next update. An acquired product keeps null until its first update, whose `before` holds what the company bought.
- When an update's reason is too little of one quality, its `scoreReason.text` ends in "this time" ("Not enough polish this time"), because the product as a whole can still have enough.
- Reading and saving it draws no game randomness, and no score or rule changes.

### The first $1M month (#2817)

The goal `mrr_1m` is the whole signal: there is no event or flag besides it.

- The `goal` event with `goalId: 'mrr_1m'` starts the staged moment. Render waits for a free place for it, holds the clock while it plays, and lets a press skip it. If no place comes within the time the designer set on #2817, the ordinary party plays instead.
- While `goals.mrr_1m.done` is true, the framed check hangs on the office wall, for the rest of the game. It isn't in `office.props`, so it takes none of their places.
- A save already past $1M a month gets the goal marked done when it's loaded, with its week and without an event: the check hangs, and no scene plays.

### The goodbye, once a game (#2241)

```js
state.flags.longestServedLeft   // weeks, saved: the longest anybody but a founder had been there when they left on their own; absent or 0 when nobody has
```

- It counts resigning after a burnout, moving on and being hired away. Somebody fired and an exposed AI don't count. The tick that emits `resign` raises it, so it already holds the person the event is about.
- A company the player takes over starts at 0: who left before the player came doesn't count.
- Render films the first person to leave after eight years. It reads the flag when a game begins or is loaded: one that already says eight years or more has had its goodbye and films nobody else.

### What people leave behind (#3134)

```js
state.leftBehind   // [{ deskId, staffId, thing, untilWeek }], saved; [] when nobody left anything
// deskId: the placed desk they had when they left
// thing: 'duck' | 'cactus' | 'globe' (a rubber duck, a cactus, a snow globe), fixed by the person's id
// untilWeek: the first week it is gone again, B.leftBehind.weeks (26) after the week they left
```

- Everybody who leaves a desk leaves a thing on it: fired, cut by the consultants, resigned, hired away, moved on. An exposed AI leaves nothing, and neither does somebody who had no desk.
- At most one entry per desk. When a second person leaves the same desk, their entry replaces the first.
- The entry stays when somebody new gets the desk, and when the desk is moved. The sim drops it at `untilWeek`, or at once when the desk is sold or gone.
- The tick or action that emits `resign` adds the entry. Render draws the thing once the person has got up, in a spot that stays free with somebody sitting there, and on Low too.
- After somebody was let go, by the player or by the consultants, a colleague writes a line in #general the week after. It is a chat line with `important` set, because Quiet Yak drops the others; UI needs nothing new. The rules for who writes and the lines are on #3134.
- No number in the game changes. The colleague and the line come from a random stream of their own.
- All of it sits behind `B.leftBehind.enabled`. While that is false the list stays empty and nobody writes, so a seeded game matches one without the feature.
- A save without the list loads with an empty one, and a company the player takes over starts with an empty one.

### How a product's customers change

```js
customerChange(state, productId) -> { joins, leaves, net }   // pure export from src/sim/index.js; works while paused
// whole customers in the week ahead, going by today's assignments; copies in use for a boxed product
// joins, leaves: 0 or more. net = joins - leaves, below 0 while the product loses customers
// all 0 for a product that is gone or was never there
```

- It is a forecast: an event, an outage that starts or a launch during the week changes the real number, so UI words it as what is happening now ("losing 340 a week") and not as a promise.
- It changes as soon as someone is assigned, like `productCauses`, so a player sees what sending a person does before the clock runs.
- Nothing here draws game randomness.

### Hiring for a cause nobody can help with

```js
runwayAfterHire(state, { job, candidateId? }) -> { weeks, warn, seniority }   // pure export from src/sim/index.js; works while paused
// job: the work the cause needs, 'maintenance' | 'support'
// weeks: the weeks of cash left with this person hired, counted as the Cash tile counts its runway (known payments ahead included). It takes in the hiring fee and everything that rises with one more person: salary, overhead per head and policies charged per person. null when cash would not run down; 0 when cash is below zero now or would be after the fee
// warn: true when weeks is not null and is under B.hireWarnWeeks (26), so also at 0
// seniority: the level it was worked out for. With a candidateId, theirs. Without one, the listed candidate with the lowest salary whose jobs include this one (only engineers for upkeep). With nobody listed, 'mid', at the typical mid-level salary of an engineer for upkeep or a support person for support
```

- It draws no game randomness.

- UI shows it where a cause has fix 'staff' and no `helpers`: the weeks a hire would leave ("Hiring would leave about 9 weeks of cash"), as a warning when `warn` is true. On the hiring list, reached from there, each candidate shows their own.
- It never blocks or refuses a hire, and the `hire` action doesn't change.
- With `weeks` null, UI says nothing about cash.
- `follower` skips a hire for a failing product when `warn` is true. The other bots don't read it.

### Jobs for someone idle

```js
jobSuggestions(state, staffId) -> [{ group, assignment, label, change, worse }]   // pure export from src/sim/index.js; 0 to 3, always in group order
// group: 'run' | 'build' | 'people'. assignment: ready for the assign action
// change, worse: [{ label, from, to, unit }], e.g. { label: 'Maintenance covered', from: 40, to: 65, unit: 'pct' }; worse is [] when nothing suffers
```

- UI shows them in the order given, never says which is best, and adds "Something else", which opens every job.

### What one more person in a job does (#3195)

```js
jobWorth(state, type) -> { type, have, need, enough, gain } | null   // pure export from src/sim/index.js; works while paused
// type: 'sales' | 'marketing' | 'support' | 'maintenance' | 'oversight' | 'security'
// null: the job has no work yet (nothing on sale, nothing automated, no attacks yet)
// have: people on it who are in
// need: how many it takes, which can be below have; null for 'sales' and 'marketing' while one more still helps
// enough: true when one more would do nothing worth saying
// gain: what one more adds now, { value, unit: 'customers' | 'hype' | 'pct' | 'points' }; customers and hype are per week
//   null when there are enough, or when one person alone would change nothing visible
//   it is about one person more, never one moved from another job: the best idle person who can do it, otherwise a typical mid-level hire
//   'marketing' counts everything a marketer does in customers, and says 'hype' only when that brings no customers worth saying
```

- UI shows `have` and `need` as a bar, what one more would bring from `gain`, and that more won't help when `enough` is true. It works out none of these itself.
- For sales and marketing without a `need`, UI shows only what one more brings, never a target.

### Someone who is worn out

```js
weeksToBurnout(state, staffId) -> { weeks, why } | null   // pure export from src/sim/index.js; works while paused
// weeks: whole weeks until they burn out if nothing changes; 0 when they are burnt out now
// why: 'tired' | 'meaning', the one that gets there first
// null: they are away, or it is more than B.rest.forecastWeeks (8) weeks off

restOptions(state, staffId) -> [{ kind, action, label, change, worse, cost }]   // pure export from src/sim/index.js; 0 to 3, always in this order
// kind: 'off' | 'job' | 'course' | 'sabbatical'
// action: ready to dispatch; only what the game would accept now
// change, worse: [{ label, from, to, unit }], as in jobSuggestions; worse is [] when nothing suffers
//   change[0] is always Energy: for a 'job', what they gain or lose a week in the old job and the new one; for the others, Energy now and on their return
//   Meaning is listed too where the option changes it
//   worse holds what waits meanwhile, e.g. { label: 'Weeks left on Quarterly Synergy', from: 3, to: 4, unit: 'count', project: { id, name, stops: false } }
//   worse[].project: { id, name, stops } | null; null for an entry that isn't about a project. stops: true when nobody would be left to finish it
// cost: { cash, weeksAway, startsIn }   // startsIn: weeks until it begins, above 0 only when a workshop has to finish first
```

- `weeks` counts a vacation that falls due, a push that ends, and that an outage stops tiring people after `B.strainOnCallWeeks`, not when it will be fixed. It can't foresee events, so UI writes "about": "Burns out in about 3 weeks". It looks only `B.rest.forecastWeeks` ahead, because a forecast further out is mostly a false alarm. With null, UI gives no forecast and doesn't say that they are safe.
- Someone burnt out keeps working at a fraction of their output and may quit, so UI never says they stop working.
- When `why` is 'meaning', UI says so. Time away gives them some Meaning back, but the same job can drain it again, so UI says that rest alone doesn't fix it, never that it doesn't help.
- A 'job' is offered only when it saves at least 1 Energy a week, and UI words it as tiring them less, never as rest, unless they would gain Energy in it. It is often missing. A 'sabbatical' needs only its policy: any number of people can be on one.
- Every option shows its cash, its weeks away and everything in `worse`. UI shows them in the order given and never says which is best. For the skills a course gives, UI reads `trainOffer`.
- A project that waits reads as a sentence: "Legalese ships 1 week later", or "Nobody is left on Legalese" when it `stops`. It can be one they aren't on, because someone on a hard problem helps every new product and update.
- With no option, UI says that nothing can start now and still opens every job.
- Neither read draws game randomness.

### The job someone comes back to (#2666)

```js
jobAfterLeave(state, person) -> { type, targetId } | null   // pure export from src/sim/index.js; works while paused; null for someone who is here
```

- After a vacation, time off, sick leave, a conference or a course, people go back to the job they had, and mentoring goes on. When that job is gone, and always after a sabbatical, they go to their role's usual one.
- UI may say where someone away will be: "Back in 2 weeks, on Legalese".

### Sick leave (#2572)

```js
B.sickLeave: { after, weeks }          // burnt out from low Energy for `after` weeks in a row: signed off for `weeks`
flags.wornOutWeeks: { [staffId]: n }   // sim's own count of those weeks; UI and render never read it
flags['awayFor_' + staffId]            // the reason someone is away, for UI to show: 'Signed off sick' for sick leave
```

- The game signs them off by itself: it isn't a question, nobody has to approve it, and it costs no cash. They are `away` like anyone on time off, and render needs nothing new.
- Only low Energy counts. Someone burnt out on low Meaning alone is never signed off, and a week in which they have recovered or are away starts the count again.
- Every week of it gives Energy back at the full rate for time away, and no Meaning.
- Time off that is already booked and vacations come first. Someone in a workshop is signed off after it ends.
- The player is told in one notice a week, however many people it is. The notice has no `topic`, so it's always shown and never only as a bubble over a desk.
- `restOptions` and `weeksToBurnout` don't foresee it. UI doesn't offer it, promise it or count down to it.
- Loading a save without `flags.wornOutWeeks` starts everyone at zero.

### What a new product comes filled in with

```js
fillInProduct(state) -> { category, angle, model, size, why, audience }   // audience: see "Who a product is for". pure export from src/sim/index.js: what the New Product form starts with
// model: null unless the angle needs one. size: always 'small'
// why: 'starter' a good first product | 'known' a pair the player has shipped, going by the fit they saw, or one that came back from training as an idea | 'new' a pair they haven't tried, fit unknown
```

- UI says why the pair is there, in the player's words, and shows the fit they saw for a 'known' pair, because the last one left can be a weak one. The player can change everything before starting.
- A 'new' pair is chosen only from what the player can see (trend, market size, price), never by its hidden fit, and UI says its fit is unknown.
- It prefers a category where the company has no product, live or being built. A second product in the same category is still a common answer, when the open ones have nothing it would offer.
- 'starter' and 'new' pairs leave out agentic angles and compliance-heavy categories. The player can still choose both.
- It draws no game randomness, so reopening the form never rerolls it. The answer can still change within a week when the company does, for example when a product ships.

### Who a product is for (#3131)

The player says who a new product is for, and the campaign for those people runs by itself at every release. The rules, tables and lists are the designer's, on #3131, and every number is in `B.audience`. The whole feature sits behind `B.audience.enabled`. While that is false, a seeded game plays as it does without the feature and UI shows none of it.

```js
AUDIENCES = ['everybody', 'fans', 'companies']   // export from src/sim/index.js; UI shows them in this order
{ type: 'startProject', kind: 'new', ..., audience }   // refused with 'No such audience' when it is given and isn't one of the three; left out, or while the feature is off, it is stored as null
project.audience, product.audience   // saved; an audience id or null
project.audienceCost                 // saved; the launch campaign's agreed price in whole dollars, set by startProject to audienceCampaign(state, audience).cost of that day; null without an audience, on every other kind of project, and in a save without it
product.audienceFit                  // saved; null | { met /*0..3*/, asks, campaign: 'ran'|'update'|'noCash', name, cost, brought }, as counted at the last release; null until a release has counted it
// campaign: 'ran', a first launch's campaign, and cost is what was paid | 'noCash', it didn't run, and cost is what it would have been | 'update', an update's smaller, free one, and cost is 0. name: the campaign's name at that release
// brought: { brand, hype }, the points this release's campaign has really added so far, before they fade; final once it ends; null when no campaign ran. After an update, the numbers of the release before are in product.release.before.audienceFit.brought

audienceFit(state, target, audience) -> { met, asks } | null   // pure export; null when audience isn't one of the three. target: a project, a product, or { category, angle } for a form that isn't started yet
// asks: always three, in this order:
//   { key: 'kind', want: 'everyday'|'first'|'serious', met }
//   { key: 'approach', met }
//   { key: 'strength', stat: 'polish'|'novelty'|'reliability', have, need, met }   // whole percents of the work so far; have is rounded down. For an update's project that is the product as it would be with the update in it: its own stats at the share an update keeps, plus the update's work
// met on an ask: true, false, or null while it isn't known yet: 'strength' (with have null) until the project has any work in it, 'kind' and 'approach' while the form has no category or angle
// met on the whole: how many asks are true

audienceCampaign(state, audience) -> { name, cost, hypeWeeks, brandWeeks, hype, brand }   // pure export: what the campaign of a product started today would be
// name: the period's own name for it, which can be another one by the launch. cost: the price if building starts now, whole dollars, one week of income but never less than the minimum. hype, brand: totals before the fit and the marketers

campaignBrandShare(state, product) -> number | null   // pure export: the share of its brand the product's launch campaign is building now, 0 to 1, by the product's health; null while no launch campaign is running. An update's campaign isn't one

{ type: 'launch', ..., prevAudienceFit }   // the product's audienceFit from before this release, the whole object, so UI can say which ask changed; null on a first launch, and at an update when no release had counted it yet

campaigns: [{ id, channel, audience, name, strength, productId, projectId, weeksLeft }]
// strength: what the campaign's hype and brand are multiplied by, set when it starts from the fit, and a fifth of that for an update; null on the big campaigns and any bought before this rule. sim's own: UI never reads it
// audience campaigns: channel null, audience and name set (the name it started with), projectId null; weeksLeft counts to the end of the longer part
// the big campaigns, and any campaign bought before this rule: channel set, audience and name null

```

- **UI never works out an ask, a price or a name itself.** It shows what these two functions and the saved fit say, and puts its own words to `want` and `stat`.
- **Before the start:** UI picks nobody for the player and holds the start button until they choose. `fillInProduct` also returns `audience`: 'everybody' for a 'starter' pair, null for the others. The price stands next to the start button as an exact number: `startProject` saves it on the project, and the launch charges that and nothing else, whatever the company earns by then.
- **While it is being built,** `audienceFit(state, project, project.audience)` moves with the work, so UI can show "Polish 22%, needs 27%". The project's card repeats `audienceCost`. An update's project keeps `audience` null, because the audience belongs to the product: UI passes the product's.
- **At a first launch,** the fit is counted, saved on the product, and the campaign is paid at the project's `audienceCost` and starts in that same week. This holds from the very first product on, whether Marketing has unlocked or not. The launch starts at 0 hype. A project in an older save that already has `bankedHype`, or a campaign running on it, keeps both for its launch. Without the cash it doesn't run, nothing is paid, and the product still sells by its fit. It is never refused and never asks.
- **A launch campaign builds brand only as far as its product works:** nothing at health 20 or below, all of it from 60, a straight line between. The hype doesn't depend on it. UI shows a line about it only while the share is under 1.
- **At an update,** the fit is counted again and a free, smaller campaign runs. The audience stays the same. The build card that says the update shipped also says how these people take it now, by comparing `product.audienceFit` with the event's `prevAudienceFit`.
- **'first'** means the company has no other product of that category on sale. The product itself never counts against it.
- **The launch card and the product page show `product.audienceFit`,** the fit it is selling with, not a fresh count. It is saved before the `launch` event goes out, so a card opened later, or after a load, says the same as on the day. Only `brought` keeps growing while the campaign runs.
- **When a launch campaign ends, or didn't run,** UI says what it brought (`brought`), beside what was paid and how many asks were met, so a good one and a wasted one never read alike. For 'noCash' the launch card and the note say that it didn't run, why, and that nothing was paid.
- **What the fit does to sales** is part of `productAppeal`. A weak fit (0 or 1 met) can appear in `productCauses` with `key: 'audience'`. Its `fix` is 'update' while the next update could meet one more ask (the strength is missing, or 'first' has become true) and none is being built, otherwise null.
- **When its product is sunset,** an audience campaign stops, its brand part included, without a message.
- **No audience yet:** a project or product with `audience` null gets the one that fits best at its next release, the first in the order above when two fit the same. That covers saves already under way, products that came with another company, and a won moonshot. Until then it sells as if there were no such rule. A new product that launches without one gets its campaign free at full strength ('ran', with cost 0), because nobody was told a price (`audienceCost` is null); so bots and tests that start a product pick an audience.
- **The marketers' weekly push** goes to the newest product with none of the three big campaigns. An audience campaign doesn't stop it.
- **Marketing keeps only the big campaigns:** `runCampaign` takes `documentary`, `big_game_ad` and `stadium`, for a product. Any other channel is refused with 'That runs by itself at launch now', and a `projectId` with 'Pick a product'. Campaigns that are already running play out.
- Nothing here draws game randomness, and no event, card or pause is added.

### What the company is for (#3130)

The answer to "What are we for?" is the company's ambition: three steps that fill up, and an ending of its own. The rules, names and tables are the designer's, on #3130, and every number is in `B.ambition`. The whole feature sits behind `B.ambition.enabled`. While that is false, `state.ambition` stays null, a seeded game plays as it does without the feature, and UI and render show none of it.

```js
AMBITIONS = ['craft', 'people', 'trust', 'growth']   // export from src/sim/index.js; the mission ids, in the order of the card's choices

state.ambition: null | {   // saved; null until the card is answered
  id,           // one of AMBITIONS; always the same as purpose.mission
  pickedWeek,   // the week of the pick, or of the last change of mind
  since,        // the week counting began, or null before the first $1M month
  base,         // null until then, afterwards { grown, customers }: seniors who joined as juniors, and customers, in that week
  steps: [{ count, target, week, paid }],   // always three. count: progress so far; target: null until counting begins, then fixed; week: when it was reached, or null; paid: what it paid then in whole dollars, 0 if that step had paid before
  stage,        // 0..3, how many steps are reached, in whatever order
  paidSteps,    // ['people.1', ...], every step that has ever paid; kept through a change of mind
  finished: [{ id, week }],   // ambitions with all three steps reached, oldest first; kept for good
  freeChange,   // true: the next change of mind needs no waiting (a save from before the feature)
  closing,      // null | { id, line, staffIds, productId, canFail }, from the last step until the player answers its ending
}
project.byAgents, product.byAgents   // boolean, saved; project: the engineering dial has been above 50% since it was started; product: the same for its last release. false in a save without it, except for a project while the dial is above 50% at load

ambitionStatus(state, id) -> Status | null   // pure export from src/sim/index.js. Without id: the picked ambition, null while there is none. With id: that answer as it would be if picked today, for the card. null while the feature is off
Status = {
  id, name,      // 'A place where people grow'
  today,         // the card's whole line: 'Today: 4 of your seniors joined as juniors', 'Starts when the agents arrive'
  note,          // the line above the rows, or null: 'Counts what people mostly made: engineering agents at 50% or less, from start to release'
  waits,         // 'Starts with your first $1M month', or null once the steps count
  pays,          // what a step reached now would pay, whole dollars
  bonus,         // what the last step adds to the final score, in percent (10)
  steps: [{      // always three, in the order of the design
    key,         // 'people.1'
    name,        // the short name with the real target in it: '13 seniors who joined as juniors'
    rule,        // the full rule in a sentence, for the tap
    have, target,   // whole numbers, have never above target and never rounded up to it; for unit 'score' both have one decimal
    unit,        // 'count' | 'score' | 'weeks' | 'customers'
    inRow,       // true: the weeks have to be in a row, so have can fall back to 0
    waits,       // why it can't move yet, or null: 'Opens after step 1' | 'Opens in the Agents era' | 'Starts when the agents arrive'
    week, paid,  // as saved; week null while it isn't reached
    pays,        // false when this step has paid before, so reaching it pays nothing
  }],
  stage,         // 0..3
  noRoom,        // true: a step is reached, but the office has no free place for the piece; false at stage 0 and once it stands
  next,          // index of the step to show with the goals: the first that isn't reached and doesn't wait, else the first that isn't reached; null when all three are
  dialTooHigh,   // true: 'craft' is picked and the engineering dial is above 50%
  wontCount,     // project ids that no longer count for 'craft' because agents did too much of them, and could have counted otherwise; [] for the other three
  change: { ok, reason, week },   // whether the player may change their mind now; week: the first week they can, or null when they can now
}

{ type: 'changeAmbition', id }        // -> { ok: true }; the steps start again from zero
// refused: 'No such ambition' | 'Pick what you are for first' | 'That is already what you are for' | 'You have reached that one' | 'You can change again in N weeks'
{ type: 'closeAmbition' }             // "Keep going": clears closing. Refused with 'Nothing to close' when it is null
{ type: 'retire', via: 'ambition' }   // "Retire here". Refused with 'Reach what you are for first' or 'Opens in year 10'. Without via, retire works as before
retireOptions(state).ambition: { ok, reason, id }   // id: the last one in finished, or null
gameOver.retiredVia: 'ipo' | 'acquired' | 'ambition'; gameOver.ambitionId   // the ambition it retired on, absent on every other ending
ambitionScore(state) -> number        // pure export: 1.1 once finished has an entry, else 1. scoreRun has it in, on every ending that is a win and in the projected score

{ type: 'ambitionStep', id, step, stage, name, paid }       // a step was reached and it isn't the last. step: 0..2, the row; stage: 1 or 2, how many are reached now; name: its short name; paid: dollars, 0 if it had paid before
{ type: 'ambitionDone', id, step, name, paid, closing }     // the last missing step was reached. closing: the same object as state.ambition.closing
// closing.line: the sentence under the title: '10 seniors who joined as juniors are still here.'
// closing.staffIds: who the scene is about: for 'people' the seniors who joined as juniors and are in, else []
// closing.productId: for 'craft' the release that finished it, else null
// closing.canFail: true on the late starts, where a company that plays on often still fails: UI says so on "Keep going"
```

- **UI never works out a step, a target, a pay or a name itself.** It adds only the pictures and its own line for each ambition.
- **The card** is still the decision `mission_statement`, with its hints and small effects as they are. It comes the week after the goal `mrr_1m`, or at its old time in the Agents era if that is earlier, so `purpose` can now be set before the Agents era. UI reads `ambitionStatus(state, AMBITIONS[i])` for choice `i`. The sim words the card's text for years without agents.
- **Counting begins** with the first $1M month, or with the pick if that comes later. On the card, the names show the targets as they would be today.
- **Steps can be reached in any order.** The office piece grows with `stage`, never with the number of the row. A step that is reached stays reached, also when people leave or an incident comes.
- **Two steps in one week** give two events, in the order of the rows. When the last missing one is among them, `ambitionDone` comes last.
- **The sim pays the money and writes the founder's chat line** in the tick that emits the event. UI makes the notice from the event. The sim sends no toast.
- **In the office,** the piece is one entry in `office.placed` with `itemId: 'ambition_piece'`, 2 x 2 tiles at every stage, always level 1. Render reads what to draw from `state.ambition.id` and `state.ambition.stage`, never from the entry. A trophy hangs for each entry in `finished`; the sim gives no place for those.
  - **When it comes:** in the tick `stage` goes from 0 to 1, before `ambitionStep` goes out. It passes the same check furniture does: the door stays clear and every desk can be reached.
  - **Where:** of the free 2 x 2 spots, the one nearest the back corner (smallest x + y) whose four tiles along the two sides facing the starting camera (higher x and higher y) are free and can be walked to. Without such a spot, the nearest free one. The tiles beside it aren't reserved.
  - **What the player can do with it:** move it for free, like furniture. Buying it is refused with 'Not available', upgrading with 'Nothing to upgrade' and selling with 'This one stays'. It costs nothing, has no effect and no adjacency, and counts nowhere items are counted. `ITEMS.ambition_piece` has `kind: 'ambition'`: lists of what can be bought go by `kind` and leave it out.
  - **No room:** nothing is placed, and the sim tries again every week and right after furniture is moved or sold or the office changes. Meanwhile `noRoom` is true, and Reports says "No room for it in the office yet: free 2 by 2 tiles".
  - **After an office move** it is placed anew by the same rule, once the rest has its places. An HQ expansion leaves it where it is.
  - **After a change of mind** it goes at once, and the next one comes with its own first step.
- **The closing scene** works as the first $1M month does: render waits for a free place, holds the clock while it plays, and lets a press skip it. UI then shows the ending with "Keep going", and with "Retire here" while `retireOptions(state).ambition.ok`. A game loaded with `closing` set shows the ending without the scene. The sim itself never stops for it.
- **Before year 10** "Retire here" waits in Reports, with the reason from `retireOptions`. It stays open for the rest of the game, also after a change of mind.
- **A change of mind** is possible once 52 weeks have passed since the pick or the last change. While it isn't, the button says from when, with the date of `change.week`. `count`, `target`, `week`, `since`, `base` and `stage` start again, with the values of that week. `paidSteps` and `finished` stay. Purpose drops to the new answer's starting value if it was higher, its `tests` stay, and the card's small effects don't run again.
- **'craft'** counts what the company released itself after counting began. Products that came with another company don't count. A won moonshot does, by the dial in the week it launches. An update counts for the first step only.
- **A save from before the feature** with a `purpose` gets the ambition of that answer with `freeChange: true`, picked in the week it loads. If its first $1M month is past, counting begins that week too. One past that month without a `purpose` gets the card. No event is sent for either.
- **A company the player takes over** starts with `ambition: null`.
- Nothing here draws from the game's random stream.

### Who is paying for this?

The first decision of a new company: how it is funded. It lands unused, and UI switches it on by founding with 'ask'.

```js
createGame({ ..., funding: 'ask' })   // starts on the founders' savings (the 'bootstrapped' cash plus the start's own money, brand and candidates) and leaves founding.funding null until the card is answered
state.founding.funding                // null | 'bootstrapped' | 'family' | 'preseed'; null only between founding with 'ask' and the answer. Every reader treats null as 'bootstrapped'
event 'founding_funding'              // the card, a pendingDecision with size 'company'. Choices in this order: 'bootstrapped', 'family', 'preseed'; agree is true for the last two only
effect { funding: 'bootstrapped' | 'family' | 'preseed' }   // sets founding.funding and adds what that funding has over 'bootstrapped' in B.funding: cash, brand and senior candidates
```

- Leaving `funding` out still means 'bootstrapped', so bots, tests and tools don't change. A takeover never asks: its review page keeps the original-funding choice, and one founded with 'ask' counts as 'bootstrapped'.
- **When:** the card opens in the `startProject` action that starts the company's first new product, after the project exists, with `product` and `founder` in `vars`. Nobody may be assigned yet, so `founder` is a founder who is in, preferring one already on the project. If a week would pass with no product started, the card opens at that tick instead and the week doesn't pass; `product` is then null and the card has its own text, which names no product.
- **The card and its effect draw no game randomness,** apart from the two senior candidates, who are drawn as founding draws them today.
- **It doesn't go through the queue.** It has no timer, no default and no way to close it, and no week passes while it is open. `askQueued` and `askPresented` don't fire for it, it doesn't count toward the gap between decisions, and the attention clock treats it as never having happened: no quiet, no gap and no beat follow it.
- **The numbers on the card come from `B.funding`,** as the difference from 'bootstrapped', in each choice's `hint` and effects: cash, brand, senior candidates and the share of the final score it costs. 'family' costs 1% of the final score (`scoreMult` 0.99).
- **Same company:** answering before doing anything else gives the state that founding with that funding gives today, apart from the card's own record.
- What depends on funding (family dinners, the investor's pushes, letters, the later VC offer) reads `founding.funding`, as today.
- A save made with the card open loads with it open. Saves from before it have their funding set and never see the card. The family price is read from `B.funding` when the score is worked out, so a game already under way gets the 1% as well.

### The first weeks

A new company starts with little on the screen, and the rest arrives when it matters.

```js
state.unlocks.office, state.unlocks.company   // the week that menu arrived; undefined while it is hidden. Conditions and numbers in B.menus
state.tipsSeen          // { [key]: week } | null; {} for a new company
{ type: 'seeTip', key } // records state.week for the key, once; reason: 'Bad key' unless it is a non-empty string of at most 80 characters
createGame({ ..., clock: 'firstProduct' })   // time starts with the first new product; without it, time runs from week 1
clockHeld(state) -> boolean                  // pure export from src/sim/index.js: true until that product starts
```

**Menus**
- Products and People are there from the start and have no key. AI follows the keys it has.
- A menu arrives with no event, no card and no pause, never goes away again, and delays no other unlock.
- **Nothing the player needs is ever hidden.** A menu arrives at the latest when something sends the player to it: a warning, a question, an advisor's suggestion, or a refusal it could solve. A hire refused with 'No free desk' brings Office.
- The sim refuses nothing because a menu is hidden, so bots, tests and tools play as before.
- Saves without `tipsSeen` are from before this and load both menus as 0, so both are there. A newer save keeps a hidden menu hidden.

**Tips**
- UI owns the keys and the texts, one sentence each, shown once, at the moment it is about. `seeTip` emits no event and changes nothing in play.
- Saves without `tipsSeen` load it as null, and UI then shows no tips.

**The clock**
- While it is held, `tick` returns `[]` and changes nothing: no week passes, nothing is paid or earned, no event, question or timer runs, and no game randomness is drawn. Actions work as always and cost what they cost.
- The first project of kind 'new' that starts ends the hold for good, also when it is canceled later. With `funding: 'ask'`, that is when "Who is paying for this?" opens, so its card never has to open at a tick.
- A company can't get stuck in it: when it could no longer start any product, for want of cash or of people, the hold ends as well.
- The day doesn't turn either, but the office keeps moving. UI says "Time starts with your first product" and shows no speed buttons.
- A takeover is never held. Saves from before it are never held.
- Off until its balance check has passed; UI switches it on by founding with it.

## The calmer pace (#3192)

Everything here exists only while `B.pace.enabled` is on. While it is off, nothing below is set or raised, except where it says so. While it is on, UI offers one speed and a pause.

### Renewing a product

**New in `state`**
- `product.relaunch`: absent until the first renewal, then `{ until, pull }`: the second launch that is bringing new customers. `until` is the week it ends (52 weeks after release). It fades evenly to nothing until then. UI only needs `until`.
- `project.renewal`: absent, or `{ worked, extra, extraUntil, release }`. `worked`: weeks somebody has worked on it. `extra`: it got its 8 extra weeks, by itself or because the player asked. `extraUntil`: the week they end; the project's `progress` is already full then. `release`: the player lets it out with the lower score.
- `state.flags.lastRenewalWeek`: the last week an update was in progress, or the week of the last answer to `renewal_offer`.
- `state.flags.renewalQueue`: `[productId]`, the products of the round that wait for their turn, in order. Absent or `[]` without one. A save goes on with it.

**New events (cards), both wait for an answer and never run out**

```js
pendingDecision.eventId === 'renewal_offer'   // subjectId: the product with the best gain
pendingDecision.renewal = { productId, gain, weeks, crewIds, borrowed, others: [{ productId, gain, weeks, crewIds, borrowed }] }
  // the round: the best product first, then at most two more in `others`, best gain first; `others` may be empty
  // gain: dollars a month more than leaving the product alone, on average over two years
  // weeks: how long the work takes with the people the office would send; null when nobody would work on it
  // borrowed: null, or { staffId, projectId } when the one person sent leaves another project for it. Say it before "Agree"
  // crewIds: who they are; empty when nobody can be spared. The card then says "Nobody is free. It starts as soon as somebody is."
choices: 0 'Agree' | 1 'Only some' | 2 'Not now'   // 1 is unavailable with 'Nothing else needs it yet' when others is empty

pendingDecision.eventId === 'renewal_release'   // subjectId: the product; its new version is finished and waits
pendingDecision.release = { projectId, score, was, reason, weeks }   // the score it would get, the score it has, and why it would drop
  // weeks: how many weeks somebody has worked on this version, extra weeks included and waiting left out. "Drop it" loses them
choices: 0 'Keep working on it' | 1 'Release it anyway' | 2 'Drop it'   // 0 is unavailable with 'Nobody works on it' when it has no crew
```

**Action**
- `{ type: 'resolveDecision', choice, productIds? }`. "Agree" renews the whole round and needs no list. "Only some" needs `productIds`: one or more of the products the card offers, each once. The order in the list doesn't matter, they are renewed in the card's order. Any other list is refused with `'Pick a product'`, nothing changes and the card stays open. Every other question ignores `productIds`.
- `renewal.gain` and `renewal.weeks` are the first product's, and each entry in `others` has its own. The card's own text gives the money and the weeks for the whole round together. A UI that draws the round row by row leaves that text out and adds up the weeks only, because the money never arrives at once.
- `decisionResolved.subjectId` is the first product of the round, and `renewal.productId` for "Not now".

**New functions from `src/sim/index.js`** (they change nothing)
- `renewalPreview(state, productId) -> null | { productId, gain, weeks, crewIds, borrowed }`: the same figures for the product's own page. Null with the switch off, and while the product is gone or being worked on. The player starts it there as today, with `startProject` and `kind: 'update'`.
- `renewalOutlook(state, projectId) -> null | { score, was, reason }`: from halfway through the work, while the new version is heading for a score at least 0.3 lower. Null otherwise.

**Rules**
- At most three products a round (`B.pace.renewal.round`), renewed one after another. The next question comes at the earliest 78 weeks after the last update came out, or after "Not now" (`B.pace.renewal.gapWeeks`), and none comes while an update is being worked on or a round isn't done.
- A product that is retired, sold or already being worked on when its turn comes is skipped. The round waits while nobody is there to build.
- The office sends idle engineers and designers, up to a usual crew. With none idle it sends one from maintenance if that stays covered, else one from the biggest project crew. It never takes someone who is alone on a project. A renewal without people gets someone the same way the next week, and gives no warning and no "Nobody works on it" row meanwhile.
- A finished update that would score at least 0.3 lower (`B.pace.renewal.askDrop`) first gets 8 extra weeks by itself, once, if somebody works on it. `project.renewal.extra` is true from then on, and `@officebot` says so in an ordinary #general post. `renewal_release` comes only when that wasn't enough, or when nobody works on it.
- An update holds its release while `renewal_release` waits or its extra weeks run. The crew stays on it. Extra weeks go into the quality that is missing first, and win back the old score at most.
- An update makes the product as fresh as it was at its last release. Sound work keeps the score.

### What the office settles by itself

No new fields. When a question goes by without the player, the office only takes an answer that is open, costs no money, raises nobody's pay and lets nobody go. That includes what an answer can bring later, or by chance. It also holds for a small question the player saw and left open in Yak: `unansweredChoice(state, ev, index, subjectId)` returns that answer, so "If you don't answer: ..." stays right without a change in UI.

**A question without such an answer waits for the player.** Its ask has `expiresWeek: null`, `expireAsk` refuses it with `'This one needs an answer'`, and it never opens early above 1x. A small one opens as a card then, not in Yak.

**Always waiting, whatever answers are open:** `resignation_letter`, `poached_by_bigco`, `no_show_again`, `hackathon`, `hackathon_week`, `team_offsite` and `alumni_reunion`, and like an event with `noExpire`: `big_customer_threat`. All but `resignation_letter` and `no_show_again` go away in time (see "Which waiting question goes first"). The same question doesn't come up again while one waits. If the person has left by the time the card would open, `presentAsk` returns `opened: false`.

**Still paid without asking:** `agent_invoice`, for work the player already agreed to.

### Which questions reach the player

No new fields. A question that comes up by chance is a card when its best and worst answer are clearly apart (`B.pace.stakes`), or when one of them is a founder's call. The office settles every other one. Nothing is left to luck here any more.

**New function from `src/sim/index.js`** (it changes nothing)
- `attentionSizes() -> { gap, botGapWeeks, ... }`: every value of `B.attention`, with the ones the switch replaces. `gap` is 105 instead of 90 seconds of play. With the switch off it equals `B.attention`. Whoever builds the attention clock reads this, not `B.attention`. With the switch on it also has `smallTurn` (900 seconds of play), and `botSmallTurnWeeks` (112) for the bots.

### Which waiting question goes first

**New in `state`**
- `state.asksSeen: [string]`: the kinds of question that have opened for this player (`askPresented` went out), each once: the event's id, `mail:<template>` for a letter written from a template, `chat:<template>` for a staff chat. One that ran out, or that the office settled, isn't in it. It's also kept with the switch off, where nothing reads it. A save without it loads with `[]`.
- `state.flags.lastSmallAskWeek`: the last week a `low` ask was presented. Only the bots use it.
- `state.flags.lastCalmAskWeek`: the last week a question that wasn't an emergency was presented, with `B.bigQuestions.enabled` on (#3459). Only the bots use it.
- `state.flags.lastDrawWeek`: the last week a new everyday question opened.

**A question the player has never seen** (everything but emergencies)
- It doesn't run out while it waits: `expireAsk` refuses it with `'Nobody has seen this one yet'`. It doesn't count toward `queueCap` and isn't dropped by it. It keeps its `expiresWeek`, so after 52 weeks it still goes.
- A random event doesn't come up again while any question about the same event waits in `state.asks`.

**The order.** Emergencies, follow-ups, pressing and rush questions go as before, and above 1x one that opens early goes next. For the rest `askRank` decides: the first rule that fits gives the place, and the oldest goes first on a tie. Only `src/sim/asks.js` knows the rules, and nobody else sorts questions. In short:
1. one that holds up work (`holdsWork: true`: `renewal_release`, `moonshot_checkin`), then a new era, the lockdown or the question about work after it, then a first offer or a result, then the first renewal once it has waited 13 weeks
2. a new one tied to a date or an era, then a new one that goes away by itself (`LAPSING`), then a new one a company is remembered by, or the moonshot, after 26 weeks, then any other new one that needs an answer after 52 weeks, then a later renewal after 13 weeks
3. a new everyday question, once 52 weeks have passed since the last one (`state.flags.lastDrawWeek`)
4. what is dangerous to leave, and a small one (`low` priority, not waiting for the player) whose turn it is. Its turn comes 15 minutes of play after the last `low` one opened, or after the clock started
5. what has waited long
6. what the player has seen before, and last a small one when it isn't its turn

**Questions a company is remembered by** (`MEMORABLE` in `src/data/pace-asks.js`) wait until the player has seen them, one copy at a time.

**Three go away by themselves** (`LAPSING`): `big_customer_threat`, `poached_by_bigco` and `acquisition_offer`, 26 weeks after they were queued (`B.pace.turns.lapse`), whether seen or not. `hackathon`, `hackathon_week`, `team_offsite` and `alumni_reunion` go after 52 weeks once seen (`B.attention.staleWeeks`). It's quiet: no `askExpired`, no answer is taken and nothing happens to the company. The event can then come up again. Their ask still has `expiresWeek: null`, and `expireAsk` still refuses it with `'This one needs an answer'`.

**New functions in `src/sim/asks.js`** for whoever builds the clock (they change nothing)
- `unseen(state, ask) -> boolean`: always false with the switch off and for an emergency.
- `askRank(state, ask, smallDue) -> number | null`: the place in the order above, lowest first. Null for an emergency and with the switch off: the usual order holds then. With `B.bigQuestions.enabled` on it gives a place too, by the order under "Big questions (#3459)". It doesn't know which questions open early above 1x; the clock puts those first.

### The office does the chores

Every week, after the week's work, the office:
1. sends whoever is worn out home for two weeks, the most tired first, then whoever is under 45 Meaning, the lowest first, with at most a quarter of the company away at once;
2. sends people with nothing to do to maintenance, then support, while those are short;
3. sends people with nothing to do to a project that has nobody on it, up to a usual crew.

It never takes anyone off a job, and it never touches people who are fixing an outage.

**Four questions come a little earlier with the switch on**, or the office would send the person home before they could happen (`B.pace.chores.speaksUpBelow`, 48 Meaning, just above the 45 where it does):
- `founder_burnout` comes up for a founder under 48 Meaning, instead of 40.
- `coasting_check` in Yak can also come from somebody whose mood is still `ok` but who is under 48 Meaning.
- `resignation_letter` can also come from anybody but a founder under 48 Meaning who isn't burnt out, until the player has been shown it once (`state.asksSeen`). After that it needs somebody burnt out, as with the switch off. `burnout_warning` keeps needing somebody burnt out.
- `quiet_quitter` can also be about somebody who sounds checked out (below), until the player has been shown it once. After that it needs somebody coasting, as with the switch off.

**People sound worn out a little earlier too**, in Yak chatter, office talk and the standup. Only the lines change: `mood` keeps its limits, and so do the looks that go with it.
- Checked-out lines: mood `coasting`, or mood `ok` and under 46 Meaning.
- Tired lines, in office talk only: under 45 Energy (strain over 55), instead of 40.

Every limit in this section is a number in `B.pace.chores`: `tiredFrom` (60 strain, what "worn out" means in the first chore), `lowMeaning` (45), `soundsTiredOver` (55), `soundsCoastingBelow` (46) and `speaksUpBelow` (48).

**During Crunch Mode** the office sends a tired person home only once they are burnt out. Whoever is under 45 Meaning still goes home as usual. `@officebot` says so in #general when the player switches the policy on or off, at most once in 13 weeks.

**What the player sees**
- At most one Yak line a week in #general from `@officebot`: "This week's rota: Mia is off for two weeks. Tom and Ana join maintenance." No line in a week without a change.
- No "... looks exhausted." toast while the switch is on.

**Three new fields from `needsSignals(state)`**
- `upkeepShort`: whether the maintenance warning is up. It comes when nobody is free to help, so much maintenance is missing that online products are losing health this week, and enough products are weak (under 40 health). Enough is any one of these: `weakProducts` isn't empty; the weak online products bring in at least 10% of monthly revenue together; at least 3 online products are weak and they are at least a fifth of all live products. A product in an outage doesn't count in the last two. The warning stays until this has been solved for 8 weeks. It's one warning, however many products are weak. Always false with the switch off.
- `smallWeak`: how many online products are weak without being in `weakProducts` or in an outage, for a line like "9 small products are breaking down". It's the count right now, so it can be 0 while `upkeepShort` is still up. It's also set with the switch off.
- `upkeepLosing`: whether online products are losing health this week because maintenance is missing. A failing online product's row names maintenance ("Customers are leaving. Maintenance needs ...") only while this is true; while it's false the product is recovering and has no row. With the switch off it's true at any shortage, as the row works today. The rows for a boxed product that needs a patch and for an overdue move to a new model don't use it.

**How online products recover**
- Each week an online product gains health by the share of maintenance that is covered and loses it by the share that is missing. With everything covered it gains `B.pace.healthRecovery` (3) a week, in place of `B.healthRecovery`. It still recovers, more slowly, while a small part is missing. With the switch off any shortage stops the recovery. Copies already sold wear as they do today.

**Causes on a product's page** (`productCauses`)
- `update` is only offered as the fix for `age`. `copies`, `rival`, `rivals` and `hype` come without a fix (`fix: null`).
- `age` shows from 4 lost freshness, and its figure counts all the freshness an update gives back.

### The moonshot

**Every check-in waits for the player.** `moonshot_checkin` behaves like an event with `noExpire`: its ask has `expiresWeek: null`, `opensEarly(ask)` is true, and `expireAsk` refuses it with `'This one needs an answer'`. The lab costs nothing while the card waits, and the next 26 weeks count from the answer. The office never settles one by itself.

**One new field on three cards**, `moonshot_pitch`, `moonshot_checkin` and `moonshot_result`:

```js
pendingDecision.moonshot = { name, spent, weekly, halfYear, total, weeksWith, weeksWithout, waiting, next, nextWeek }
  // spent: dollars the lab has cost so far. 0 on the pitch
  // weekly: dollars a week while it runs. halfYear: 26 weeks of that. total: the whole two years
  // weeksWith, weeksWithout: how many weeks the cash lasts with the lab's weekly cost and without it.
  //   null: it doesn't run out. 0: the cash is below zero already
  // waiting: true when a check-in or the unveiling is due. false on the pitch and on a card opened early
  // next: 'checkin' | 'unveiling', what comes next (or what waits). nextWeek: the week it comes; null while it waits, and on the pitch
```

**Action**
- `{ type: 'openMoonshot' }`: what a click on the lab's curtain does. It opens the check-in or the unveiling that waits, or, between check-ins, the `moonshot_checkin` card early (`moonshot.waiting` is false). Refusals: `'No moonshot is running'` (also with the switch off), `'Finish the open decision first'`.

**New function from `src/sim/index.js`** (it changes nothing)
- `moonshotStatus(state) -> null | the same object`: for the curtain itself. Null with the switch off and without a running lab.

**Rules**
- On a card opened early, "Keep going" changes nothing, and `choiceEffects` returns `[]` for it. "Pull the plug" works as at a check-in: the spending stops, the money is gone, 3 fame, no brand lost, and there is no second moonshot.
- The cards' `text` and `hint`s already say the figures in words, so they read right before UI draws them. A UI that draws `moonshot` itself should not repeat them.
- Saves: `flags.moonshot.spent` is new. A lab funded before it existed counts as having run every week since it was funded.

### The pension fund of a 1990 company (#3306)

```js
state.flags.dotcom.pension   // dollars a week; absent for every other start, before the market warning and with the switch off
```

- It is fixed at the market warning, a year before the bust: that week's payroll times `B.dotcom.pensionPayrolls`, rounded to $100. The market warning names it (`dotcom_warning`, a message and a #general post without answers), so UI adds nothing.
- It is paid every week of the bust and nowhere else. The weekly costs have it as a line of their own, `pension`, 0 when nothing is due. UI calls it "Pension fund" and leaves the line out at 0.

### Prices

- Customers pay 18% less than the category's price. `customerPrice` already counts that, `base` included. UI reads prices there and never from the category data.

## Theme packs (#547)

Packs change how the company looks and sounds, never how strong it is: an earned pack adds props, staging, copy and Yak lines, and no choice that moves money or stats. designer's call and the owner's answers are on #547.

```js
createGame({ ..., packs })      // packs: array of pack ids active for this company; omitted means the two base packs
state.founding.packs: [packId]  // fixed for the run; saves without it load with ['cubicle_classics', 'incubator_season']
{ type: 'featEarned', featId }  // emitted once per run, from the tick or the action in which the feat happens (a decision choice can earn one)
```

| packId | Starts | Earned by (featId) | Gates |
|---|---|---|---|
| `cubicle_classics` | unlocked, on | (base) | events `banner_company`, `cover_sheets`, `the_stapler`, `efficiency_consultants`, `printer_jam` (and prop `printer_out_of_order`), `saturday_ask` |
| `incubator_season` | unlocked, on | (base) | events `incubator_house`, `the_box`, `tabs_or_spaces`, `is_it_kielbasa`, `oat_milk`; the `squish` research node stays in the base game with its effects, and the pack gates only its "Squish" name and launch post (off, the node shows a plain name and the generic research "shipped" post) |
| `throwback` | locked | `boxed_to_dotcom`: from a pre-internet start, ship a boxed product and reach the Dot-com era | render only: outside its own eras the office mixes in early-era looks (CRT desks and cubicles, period wardrobe and tees, the pager billboard), fixed per desk and per person; no Build item or player choice |
| `incident_room` | locked | `restored_from_backup`: after a ransomware breach, restore from backups instead of paying, and recover | war-room dressing for ops and the NOC, three Yak lines |
| `rival_trophies` | locked | `outlasted_rival`: the rival's status becomes `dead` or `acquired` while the company runs | render moves the rival dartboard (drawn from rival state in `src/render/rival.js`) to the trophy case and adds a plaque; two Yak lines |

- The sim gates each pack's content on `state.founding.packs` and nothing else; a loaded save keeps the packs it started with.
- Unlocks live outside any save, in one local-storage record owned by `src/save/`: `{ packs: [packId] }`, holding the earned packs. ui writes a pack to it on `featEarned` and shows "Unlocked for your next company". Settings has "Reset unlocks", which empties it.
- The founding screen lists every pack: unlocked ones as switches (earned packs default on), locked ones with their feat as the hint. Era starts are never gated by packs.
- Bots found with the two base packs unless a balance run asks otherwise.
