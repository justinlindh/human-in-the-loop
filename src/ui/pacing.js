// The pacing switches (B.pacing in the balance table). A key that is false or missing is off.
import { B } from '../sim/balance.js';

export const pacingOn = (key) => B.pacing?.[key] === true;
