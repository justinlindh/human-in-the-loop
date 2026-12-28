// How many running speeds the game has. At the calmer pace (B.pace.enabled) there is one, and a pause.
import { B } from './content.js';

export const oneSpeed = () => !!B.pace?.enabled;
export const clampSpeed = (k) => (oneSpeed() && k > 0 ? 1 : k);
