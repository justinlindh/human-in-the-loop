// Theme packs: bundles of looks, words and Yak lines a company is founded with. A pack never changes how strong
// the company is. Base packs start unlocked and on; the others unlock for every later company through a feat
// earned in one run. events lists the decisions a pack owns; with the pack off they never happen.
export const PACKS = [
  { id: 'cubicle_classics', name: 'Cubicle Classics', base: true, feat: null,
    blurb: 'A banner with a question, cover sheets for the cover sheets, a much-loved stapler and a printer with opinions.',
    events: ['banner_company', 'cover_sheets', 'the_stapler', 'efficiency_consultants', 'printer_jam', 'saturday_ask'] },
  { id: 'incubator_season', name: 'Incubator Season', base: true, feat: null,
    blurb: 'An incubator with a hot tub, a very shiny box, a lobby full of oat milk and the eternal tabs question.',
    events: ['incubator_house', 'the_box', 'tabs_or_spaces', 'is_it_kielbasa', 'oat_milk'] },
  { id: 'throwback', name: 'Throwback', base: false, feat: 'boxed_to_dotcom',
    blurb: 'CRT desks, period wardrobe and the pager billboard turn up in every era. The past never quite leaves.',
    events: [] },
  { id: 'incident_room', name: 'Incident Room', base: false, feat: 'restored_from_backup',
    blurb: 'A proper war room for ops: cots, a pizza-box tower and a framed skull, for morale.',
    events: [] },
  { id: 'rival_trophies', name: 'Rival Trophies', base: false, feat: 'outlasted_rival',
    blurb: 'Their dartboard goes in your trophy case, under a plaque. Gloating, but tasteful.',
    events: [] },
];

export const PACK_IDS = PACKS.map((p) => p.id);
export const BASE_PACKS = PACKS.filter((p) => p.base).map((p) => p.id);
// The packs a company is founded with: the known ids asked for, in pack order, or the base packs when none are.
export const foundingPacks = (packs) => (Array.isArray(packs) ? PACK_IDS.filter((id) => packs.includes(id)) : [...BASE_PACKS]);

// What earns each locked pack. hint is shown on the founding screen while the pack is locked.
export const FEATS = {
  boxed_to_dotcom: { pack: 'throwback', hint: 'Found a company before the internet, ship a boxed product, and make it to the Dot-com era.' },
  restored_from_backup: { pack: 'incident_room', hint: 'After a ransomware breach, restore from backups instead of paying, and get back up.' },
  outlasted_rival: { pack: 'rival_trophies', hint: 'Outlast your rival: be there when it shuts down or sells.' },
};

// Content outside events that a pack owns: with the pack off, these rows show their plain copy instead.
export const PACK_COPY = {
  research: { squish: { pack: 'incubator_season', plain: { name: 'Compression Tuning' } } },
};

// Incident Room: said in #incidents as an outage starts, one line per outage, each line once a run.
export const INCIDENT_ROOM_LINES = [
  'War room is open. Someone brought the cots up from storage, which says a lot about the last one.',
  'The pizza-box tower has one rule: we are not done until it is taller than the outage.',
  'The framed ransomware skull is watching us work. Nobody has suggested taking it down. Nobody dares.',
];

// Rival Trophies: said on the first and second anniversaries of outlasting the rival.
export const RIVAL_TROPHY_LINES = [
  'One year since we outlasted {rival}. Their dartboard hangs in the trophy case now. Someone still throws a dart at it on Fridays, out of respect.',
  'Two years since {rival} left the race. The plaque gets polished more often than the servers.',
];
