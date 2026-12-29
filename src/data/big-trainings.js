// The big trainings: a few people away together for weeks. Prices, weeks and gains are in B.bigTraining.trainings.
// skill: what a school teaches everybody; null where it depends on the person's role (roleSkills: how many of the
// skills their role uses most).
export const BIG_TRAININGS = {
  shipping_school: { id: 'shipping_school', name: 'Shipping school', desc: 'Six weeks of building things people asked for. They come back suspicious of the word "roadmap".', skill: 'features' },
  design_school: { id: 'design_school', name: 'Design school', desc: 'Six weeks of moving one button until it is right. They will notice your slides.', skill: 'polish' },
  reliability_camp: { id: 'reliability_camp', name: 'Reliability camp', desc: 'Six weeks in the woods with a pager. What survives goes to production.', skill: 'reliability' },
  idea_lab: { id: 'idea_lab', name: 'Idea lab', desc: 'Six weeks of sticky notes, two of which are good.', skill: 'novelty' },
  masterclass: { id: 'masterclass', name: 'Masterclass', desc: 'Ten weeks with somebody who wrote the book, and regrets chapter four.', skill: null, roleSkills: 2 },
  grand_tour: { id: 'grand_tour', name: 'Grand tour', desc: 'Four weeks of visiting people who do this for a living and also seem happy. It rubs off.', skill: null, roleSkills: 1 },
};
