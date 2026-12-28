// Yak jokes that quote the player's own motto (#3331), each told at most once per company. `on` is the moment that
// brings one up (MOMENTS in src/sim/motto.js). `a` posts and `b` answers; `newHire` and `founder` say who one of them
// has to be. The motto is free text, so {motto} brings its own quotation marks, and a line only puts a space, a comma or
// nothing after it: its last character may already be a full stop, a question mark or no punctuation at all.
export const MOTTO_JOKES = [
  { id: 'first_day', on: 'hire', a: 'newHire', turns: [
    ['a', 'First day. I was told the motto is {motto} and that everything else is in the docs.'],
    ['b', 'There are no docs.'],
  ] },
  { id: 'leadership', on: 'goodLaunch', channel: 'wins', turns: [
    ['a', '{product} got {score} out of 10. I would like to thank our motto, {motto}, for its leadership.'],
    ['b', 'It has asked for a raise.'],
  ] },
  { id: 'in_quotes', on: 'poorLaunch', turns: [
    ['a', 'One review of {product} is just our motto, in quotes: {motto}'],
    ['b', 'Is that good?'],
    ['a', 'They are not the nice kind of quotes.'],
  ] },
  { id: 'not_an_answer', on: 'outage', turns: [
    ['a', 'A customer asked when {product} will be back. I panicked and sent them our motto.'],
    ['b', 'And?'],
    ['a', 'They say {motto} is not a time.'],
  ] },
  { id: 'the_apology', on: 'outage', turns: [
    ['a', 'I drafted the apology for {product}. It ends with {motto} and I am told that part has to go.'],
    ['b', 'Keep it. Cut the part where we say it will never happen again.'],
  ] },
  { id: 'last_slide', on: 'copied', turns: [
    ['a', '{rival} announced our features today. Their last slide says: {motto}'],
    ['b', 'That is our motto.'],
    ['a', 'It is also our slide. Our logo is still in the corner.'],
  ] },
  { id: 'fragile', on: 'move', turns: [
    ['a', 'One of the moving boxes just says {motto} on the side. What is in it?'],
    ['b', 'The motto. Careful, it is fragile.'],
  ] },
  { id: 'assets', on: 'lowCash', turns: [
    ['a', 'I made a list of everything we own. Desks, chairs, and our motto, {motto}, which I put down as zero dollars.'],
    ['b', 'So it is the only thing here that has not lost value.'],
  ] },
  { id: 'forty_versions', on: 'model', turns: [
    ['a', 'I asked {model} to improve our motto. It sent back forty versions of {motto} and called every one of them bold.'],
    ['b', 'Were any of them better?'],
    ['a', 'One had a rocket.'],
  ] },
  { id: 'four_seconds', on: 'years', b: 'founder', turns: [
    ['a', 'All these years of {motto} and I still do not know who came up with it.'],
    ['b', 'Me. It took about four seconds.'],
  ] },
];
