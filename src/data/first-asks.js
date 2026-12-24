// Events the player is asked about until they have seen each once in this company; after that the office
// settles them like any other. EVENTS carries the mark as `firstAsk`.
// always: choices that matter, so every roll is a question. whenQuiet: fun ones, a question only when nothing
// else is waiting or open. untilSeen: every roll is a question, and one can't run out before it has been seen.
const ALWAYS = [
  'senior_grumble', 'junior_overwhelmed', 'junior_asks_mentor', 'pivot_pitch', 'enterprise_rfp', 'poached_by_bigco',
  'resignation_letter', 'big_customer_threat', 'four_day_week', 'ai_first_mandate', 'ceo_replace_support',
  'efficiency_consultants', 'onprem_bank', 'open_plan_office', 'founder_burnout', 'pay_equity_question',
  'rebrand',
];
const WHEN_QUIET = [
  'pet_request', 'cat_request', 'conference_expo', 'ai_summit', 'ai_summit_panel', 'ai_summit_hackathon',
  'team_offsite', 'hackathon_week', 'printer_jam', 'the_box', 'the_stapler', 'saturday_ask', 'blockchain_pitch',
  'is_it_kielbasa', 'ping_pong', 'coffee_wanted', 'cover_sheets', 'banner_company',
];
const UNTIL_SEEN = ['family_dinner', 'investor_growth_push'];

export const FIRST_ASKS = {
  ...Object.fromEntries(ALWAYS.map((id) => [id, 'always'])),
  ...Object.fromEntries(WHEN_QUIET.map((id) => [id, 'whenQuiet'])),
  ...Object.fromEntries(UNTIL_SEEN.map((id) => [id, 'untilSeen'])),
};
