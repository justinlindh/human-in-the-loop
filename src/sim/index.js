// Public surface of the simulation. Importing a system module registers it.
import './systems.js';

export { createGame, FUNCTIONS, SAVE_VERSION } from './state.js';
export { tick } from './tick.js';
export { dispatch } from './actions.js';
export { dateOf, calendarDate } from './util.js';
export { advice } from './advisors.js';
export { policyCost, weeklyCosts } from './economy.js';
export { productAppeal, totalMrr, officeGateReason, brokenTime } from './products.js';
export { oversightRequired, oversightProvided } from './automation.js';
export { categoryLeaders } from './market.js';
export { securityPosture } from './incidents.js';
export { scoreRun, retireVia, retireOptions, ipoBlocker } from './endgame.js';
export { placementCheck, suggestPlacement, adjacencyPreview, footprintCells, seatTile, seatOf, deskCapacity, deskCap, nextExpansion } from './office.js';
export { trainReason, trainOffer } from './training.js';
export { careerPaths } from './progression.js';
export { jobAfterLeave } from './staff.js';
export { opensEarly, isDated } from './asks.js';
export { stageIncentive } from './incentives.js';
export { postOptions } from './posts.js';
export { goalHelpers, goalText } from './goals.js';
export { needsSignals } from './needs.js';
export { choiceEffects } from './choice-effects.js';
export { customerChange, productCauses } from './causes.js';
export { runwayAfterHire } from './hire-runway.js';
export { jobSuggestions } from './jobs.js';
export { restOptions, weeksToBurnout } from './rest.js';
export { fillInProduct } from './fill-in.js';
