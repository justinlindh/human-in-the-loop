import { calendarDate } from '../sim/util.js';
import { packOn } from './packs.js';

// Era art is on for any company founded in an era mode, which follows its saved calendar and era, and
// for a fixed preview (`?eras&eraArt=<era>`, the mock scenes). A Classic founding keeps the ordinary
// office, and `?eras=0` (or `off`, `false`) keeps it for every company, as it turns off era starts.
const query = new URLSearchParams(globalThis.location?.search ?? '');
const ERAS = ['preinternet', 'dotcom', 'dotcom-bust', 'web2', 'classic', 'chatgbt', 'agents', 'consolidation', 'plateau', 'calendar'];
export const ERAS_OFF = ['0', 'off', 'false'].includes((query.get('eras') ?? '').toLowerCase());
const selected = query.get('eraArt');
export const ERA_ART_PREVIEW = !ERAS_OFF && query.has('eras') && ERAS.includes(selected);
// `?eras` loads the era models with the rest at the start (previews, checks and tools that step the
// game without waiting); otherwise they load once a company needs them (eraArtWanted).
export const ERA_MODELS_AT_START = !ERAS_OFF && query.has('eras');
export const ERA_ART_MODELS = [
  'era_crt_desk', 'era_cubicle', 'era_sock_billboard',
  'era_retail_boxes', 'era_floppy_stack', 'era_cd_spindle', 'era_dotcom_board',
  'era_web2_badge', 'era_y2k_clock', 'era_y2k_sticker', 'era_payphone', 'era_video_sign',
  'era_pager_billboard', 'era_lease_billboard', 'era_beta_billboard', 'era_led_billboard',
  'era_desk_phone', 'era_dot_matrix', 'era_fax', 'era_rolodex', 'era_corkboard',
  'era_delivery_bike', 'era_hire_scooter', 'era_drone', 'era_datacentre', 'era_datacentre_build', 'era_datacentre_overgrown',
  'era_datacentre_plot',
];

// Modern-era street life (surroundings.js): the neighbour that becomes a data centre, who rides the
// street, whether hire scooters stand on the pavement, and how many parcel drones fly past.
export const ERA_STREET = {
  classic: { datacentre: 'era_datacentre_plot', bikes: [5, 10], scooters: true },
  chatgbt: { datacentre: 'era_datacentre_build', bikes: [5, 10], scooters: true },
  agents: { datacentre: 'era_datacentre', bikes: [8, 16], scooters: true, drones: 3 },
  consolidation: { datacentre: 'era_datacentre', bikes: [10, 18], drones: 1 },
  plateau: { datacentre: 'era_datacentre_overgrown', bikes: [6, 12], cyclists: true, quiet: true },
};

const eraArtOn = (state) => ERA_ART_PREVIEW || (!ERAS_OFF && !!state.founding?.startEra);
// Whether this company wears era art or era clothes (an era start, or the Throwback pack), so the
// era models must be loaded first.
export const eraArtWanted = (state) => !!state && (eraArtOn(state) || packOn(state, 'throwback'));
// Whether the company the renderer last synced wears era art; builds read it.
let active = ERA_ART_PREVIEW;
let throwback = false;
export const eraArtActive = () => active;
export const throwbackActive = () => throwback;
export const eraArtCrt = (era) => active && ['preinternet', 'dotcom', 'dotcom-bust'].includes(era);
// The Throwback pack (#547): where the era has no CRTs of its own, every third desk keeps one, with
// its cubicle and period gear, fixed by the desk's seed.
export const throwbackCrt = (seed, era) => throwback && !eraArtCrt(era) && seed % 3 === 1;

// The renderer calls this at the top of each sync, before anything is built.
export function syncEraArt(state) {
  active = eraArtOn(state);
  throwback = packOn(state, 'throwback');
  return eraArtEra(state);
}

export function eraArtEra(state) {
  const actual = state.era?.id ?? 'classic';
  if (!eraArtOn(state)) return actual;
  if (ERA_ART_PREVIEW && selected !== 'calendar' && !state.founding?.startEra) return selected;
  if (actual === 'dotcom' && state.flags?.dotcom) return state.flags.dotcom.phase === 'bust' ? 'dotcom-bust' : 'dotcom';
  if (actual === 'preinternet' || actual === 'web2') return actual;
  const year = calendarDate(state).year;
  if (year < 1995) return 'preinternet';
  if (year < 2001) return 'dotcom';
  if (year < 2004) return 'dotcom-bust';
  if (year < 2019) return 'web2';
  return ['classic', 'chatgbt', 'agents', 'consolidation', 'plateau'].includes(actual) ? actual : 'classic';
}

export function eraBillboard(era) {
  if (era === 'preinternet') return ['era_pager_billboard', 'painted'];
  if (era === 'dotcom') return ['era_sock_billboard', 'painted'];
  if (era === 'dotcom-bust') return ['era_lease_billboard', 'box'];
  if (era === 'web2') return ['era_beta_billboard', 'box'];
  return ['era_led_billboard', 'led'];
}

export const ERA_ADS = {
  classic: ['Disrupting', 'Tuesday.'],
  chatgbt: ['Prompt Engineer.', '$400K.'],
  agents: ['Pay-per-thought.', 'Our agents', 'think a LOT.'],
  consolidation: ['This billboard', 'has been', 'acquired.'],
  plateau: ['MADE BY', 'HUMANS*', '*mostly'],
};
