// What somebody leaves on their desk, by the name a line gives it.
export const THING_NAMES = { duck: 'rubber duck', cactus: 'cactus', globe: 'snow globe' };

// What a colleague writes the week after somebody was let go, by a fixed number that saves remember.
// {gone} is the first name, {thing} what is on their desk. None of them blames the player.
// kind: friend (anybody), mentor (theirs), junior (the one they were mentoring), short (they had only just
// started), several (three or more went at once).
export const LEFT_LINES = {
  1: { kind: 'friend', text: '{gone} left the {thing}. I\'m not moving it.' },
  2: { kind: 'friend', text: 'Saved {gone} a seat at lunch. Habit.' },
  3: { kind: 'friend', text: 'I still turn around to ask {gone} things. The chair is very patient.' },
  4: { kind: 'friend', text: 'Found {gone}\'s snack drawer. I\'m not ready to talk about it. I did eat the snacks.' },
  5: { kind: 'friend', text: '{gone} always said good morning to the printer. Somebody should keep doing that.' },
  6: { kind: 'friend', text: 'It\'s quiet without {gone}.' },
  7: { kind: 'friend', text: 'I owe {gone} five dollars. I\'m going to pay it. Eventually.' },
  8: { kind: 'friend', text: 'The {thing} is looking at me. I think it misses {gone} too.' },
  9: { kind: 'friend', text: 'Nobody laughs at my jokes now. {gone} did. Once.' },
  10: { kind: 'friend', text: 'Turns out {gone} was the one who refilled the coffee. We know that now.' },
  11: { kind: 'friend', text: 'Had dinner with {gone} last night. They\'re doing fine. They asked about the {thing}.' },
  12: { kind: 'friend', text: 'If anyone needs the {thing}, ask me first. The answer is no.' },
  13: { kind: 'mentor', text: 'I taught {gone} everything I know. It took one afternoon. I\'d do it again.' },
  14: { kind: 'junior', text: '{gone} taught me most of what I know. The rest I broke by myself.' },
  15: { kind: 'short', text: 'I never learned how {gone} takes their coffee. That feels wrong.' },
  16: { kind: 'short', text: '{gone} had only just found the good stapler.' },
  17: { kind: 'several', text: 'So many empty desks. I keep counting them.' },
  18: { kind: 'several', text: 'Lunch was very quiet today.' },
  19: { kind: 'several', text: 'Somebody should look after all the things they left. I\'ll do it.' },
};
