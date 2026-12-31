// The big questions about money, people and chances (B.bigQuestions): what each one is about, and how long its kind rests.
// events.js and mail.js put these on the event or the letter of that id. kind: shared by questions that count as one,
// its own id when absent. rests: B.bigQuestions.rests when absent. once: it comes once a game. bigSubject: in place of
// the event's subject.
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
  big_customer_threat: { ...money, bigSubject: 'topOnlineProduct' }, alumni_competitor: money,
  floor_next_door: once(money), noc_bet: once(money), agent_invoice: once(money), agent_bill: once(money), efficiency_consultants: once(money), hearing_report: once(money),
  four_day_week: once(people), ceo_replace_support: once(people), ai_first_mandate: once(people), open_plan_office: once(people),
  rival_megaround: once(chance),
};

export const BIG_LETTERS = {
  partnership_offer: chance,
  recruiter_poach: { ...people, bigKind: 'poached_by_bigco' },
};

// Answers that do something else in a big question. about: which facts sim/big-answers.js works out for them. answers:
// by the choice's place, what replaces its hint and effects, given the choice as it is otherwise.
const summitGamble = (f) => ({ 2: (c) => ({ hint: `${c.hint}. ${f.why}`, effects: { ...c.effects, gamble: { ...c.effects.gamble, p: f.p } } }) });
const booth = (f, size) => (c) => ({ hint: `${c.hint}. ${f.name} launched ${f.launched}: customers +${f[size]}%`, effects: { ...c.effects, customersPct: f[size] } });

export const BIG_ANSWERS = {
  conference_expo: { about: 'newest', answers: (f) => ({ 1: booth(f, 'small'), 2: booth(f, 'big') }) },
  ai_summit: { about: 'summit', answers: summitGamble },
  ai_summit_panel: { about: 'summit', answers: summitGamble },
  ai_summit_hackathon: { about: 'summit', answers: summitGamble },
  poached_by_bigco: { about: 'recruiter', answers: (f) => ({
    0: (c) => ({ hint: '+20% salary and a bonus of {$10000|$10k}; they and the team see loyalty pay', effects: { ...c.effects, cash: -10000 } }),
    2: (c) => ({ hint: `+8% salary. The recruiter will call again, and they may still leave within ${f.weeks} weeks`, effects: { ...c.effects, counterOffer: true } }),
  }) },
  big_customer_threat: { about: 'customer', answers: (f) => ({
    0: () => ({ hint: `-${f.price}, what they pay in ${f.months} months. They stay`, effects: { cash: -f.cost } }),
    1: () => ({ hint: `They may leave, with ${f.pct}% of {product}'s customers. ${f.why}`, effects: { gamble: { p: f.p, effects: { customersPct: -f.pct } } } }),
  }) },
};
