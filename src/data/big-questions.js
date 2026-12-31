// The big questions about money, people and chances (B.bigQuestions): what each one is about, and how long its kind rests.
// events.js and mail.js put these on the event or the letter of that id. kind: shared by questions that count as one,
// its own id when absent. rests: B.bigQuestions.rests when absent. once: it comes once a game.
const SAASCON = { big: 'chance', bigKind: 'saascon', rests: 48 };
const SUMMIT = { big: 'chance', bigKind: 'ai_summit', rests: 100 };
const chance = { big: 'chance' };
const people = { big: 'people' };
const money = { big: 'money' };
const once = (about) => ({ ...about, onceBig: true });

export const BIG_EVENTS = {
  conference_expo: SAASCON, pre_trade_show: SAASCON,
  ai_summit: SUMMIT, ai_summit_panel: SUMMIT, ai_summit_hackathon: SUMMIT,
  enterprise_rfp: chance, pivot_pitch: chance, deals_open: chance, pre_magazine_review: chance, pre_distributor_exclusive: chance,
  pre_shareware_bbs: chance, the_box: chance, onprem_bank: chance, is_it_kielbasa: chance, rebrand: chance,
  moonshot_checkin: { ...chance, rests: 0 },
  poached_by_bigco: people, pay_equity_question: people, alumni_referral: people, quiet_quitter: people, founder_burnout: people,
  big_customer_threat: money, alumni_competitor: money,
  floor_next_door: once(money), noc_bet: once(money), agent_invoice: once(money), agent_bill: once(money), efficiency_consultants: once(money), hearing_report: once(money),
  four_day_week: once(people), ceo_replace_support: once(people), ai_first_mandate: once(people), open_plan_office: once(people),
  rival_megaround: once(chance),
};

export const BIG_LETTERS = {
  partnership_offer: chance,
  recruiter_poach: { ...people, bigKind: 'poached_by_bigco' },
};
