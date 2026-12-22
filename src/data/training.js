// Training programs for the train action. awayWeeks sends the person away (mood 'away') while they learn. skill,
// meaning and knowledge are the usual gain; what lands varies within the ranges in B.training (trainOffer gives them).
export const TRAINING = {
  workshop: { id: 'workshop', name: 'Workshop', desc: 'A focused day of practice. XP, and one skill goes up.', cost: 2000, xp: 30, skill: 3, meaning: 0, brand: 0, knowledge: 0, awayWeeks: 0 },
  conference: { id: 'conference', name: 'Conference', desc: 'A week of talks and hallway chats. Big XP, a meaning lift, a little brand, and something new to try.', cost: 8000, xp: 80, skill: 0, meaning: 10, brand: 0.5, knowledge: 0, awayWeeks: 1 },
  course: { id: 'course', name: 'Course', desc: 'Two weeks deep in the fundamentals. XP, know-how, and the skills their job leans on.', cost: 5000, xp: 60, skill: 0, meaning: 0, brand: 0, knowledge: 15, awayWeeks: 2 },
};

// The traits a breakthrough can bring back, by role. None of them has a drawback.
export const TRAINING_TRAITS = {
  engineer: ['tinkerer', 'pragmatist', 'steady', 'fast_learner'],
  designer: ['tinkerer', 'steady', 'fast_learner', 'pragmatist'],
  marketer: ['hype_machine', 'people_person', 'fast_learner', 'steady'],
  support: ['people_person', 'steady', 'pragmatist', 'fast_learner'],
  sales: ['people_person', 'hype_machine', 'steady', 'fast_learner'],
  security: ['pragmatist', 'steady', 'fast_learner', 'tinkerer'],
};
