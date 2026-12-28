// Questions with a place of their own in the line while B.pace is on (askRank in src/sim/asks.js).

// The ones a player remembers a company by. Each waits until it has been seen, one copy at a time.
export const MEMORABLE = new Set([
  'printer_jam', 'conference_expo', 'ai_summit', 'ai_summit_panel', 'ai_summit_hackathon', 'ping_pong', 'the_box', 'saturday_ask',
  'is_it_kielbasa', 'efficiency_consultants', 'rival_appears', 'dotcom_y2k_oncall', 'dotcom_ipo_frenzy', 'lockdown_start', 'tabs_or_spaces',
]);

// The ones where leaving it hurts: those that need an answer go ahead of the others that do. `mail:` is a letter.
export const DANGER = new Set([
  'outage_unfixable', 'data_exfiltration', 'ransomware', 'agent_db_wipe', 'agent_prompt_injection_leak', 'support_refund_hallucination',
  'credential_stuffing', 'phishing_ceo', 'resignation_letter', 'mail:recruiter_poach', 'no_show_again', 'bridge_loan', 'last_bet', 'supply_chain',
]);

// Offers and threats that go away by themselves after B.pace.turns.lapse weeks, whether or not they need an answer.
export const LAPSING = new Set(['big_customer_threat', 'poached_by_bigco', 'acquisition_offer']);
