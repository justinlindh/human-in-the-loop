// What a staged prop says for itself when its event was settled with no card (quietEvent), as a small note
// over the prop: one line per choice, by event, in the order of the event's choices. null means that choice
// has no line, and a list holds the wordings of an outcome that comes round often, said in turn. An event
// without an entry shows its prop alone. Where a line exists, src/ui/ambient.js leaves out its own short
// bubble, so one event never says itself twice.
export const QUIET_CAPTIONS = {
  // By the door
  cat_request: ['Someone asked to bring a cat in. It lives here now.', [
    'Someone asked to bring a cat in. We said no.',
    'Someone thinks the office needs a cat. We said it doesn\'t.',
  ]],
  pet_mishap: ['A pet chewed a cable during a demo. We laughed, and lost some time.', 'A pet chewed a cable during a demo. Pets stay home on demo days now.'],
  efficiency_consultants: ['Two consultants came in. We paid them, and two people lost their jobs.', 'Two consultants came in. We paid for their report and filed it.', 'Two consultants came in. We sent them home, and they blogged about it.'],
  oat_milk: ['An agent ordered far too much oat milk. We paid to send it back.', 'An agent ordered far too much oat milk. We kept it.', 'An agent ordered far too much oat milk. We gave it away.'],
  // On a wall
  team_offsite: [[
    'The team wanted an offsite. We paid for a cabin.',
    'The team asked for a few days away. We booked a cabin and paid for it.',
  ], 'The team wanted an offsite. We said maybe next quarter.'],
  open_plan_office: ['Someone wanted an open-plan office. The walls went, and so did the quiet.', 'Someone wanted an open-plan office. We kept the walls.'],
  agent_invoice: ['The agents sent an invoice. We paid it.', null],
  floor_next_door: [null, 'The floor next door is empty. We haven\'t taken it.'],
  cloud_bill: ['The hosting bill went up. We stopped other work to cut it.', 'The hosting bill went up. We paid it.'],
  ping_pong: ['Someone wanted a ping-pong table. We bought one.', 'Someone wanted a ping-pong table. We said not yet.'],
  conference_expo: [[
    'SaaSCon is next week. We\'re staying home.',
    'SaaSCon is back. We kept the booth money.',
    'SaaSCon is next week. We\'ll be at our desks instead.',
    'SaaSCon again. We read the flyer, then went back to work.',
    'SaaSCon wants us to take a booth. We said not this year.',
    'Is it SaaSCon already? We\'re not going.',
    'SaaSCon is next week. We\'ll miss it, mostly for the free coffee.',
  ], 'SaaSCon is next week. We paid for a small booth.', 'SaaSCon is next week. We paid for a big booth.'],
  banner_company: ['Someone ordered a banner. We hung it, and it\'s wearing on people.', 'Someone ordered a banner. We hung it as a joke.', 'Someone ordered a banner. We paid to send it back.'],
  the_box: ['A rival launched a box. We paid to build our own.', 'A rival launched a box. We stuck to software.', 'A rival launched a box. We made fun of it.'],
  // At someone's desk
  resignation_letter: ['Someone handed in their notice. We gave them a raise, and they stayed.', 'Someone handed in their notice. They\'re taking a sabbatical instead.', 'Someone handed in their notice. We wished them well.'],
  hackathon: [[
    'Someone wanted a weekend hackathon. We paid for it, shortcuts and all.',
    'The team got its hackathon weekend. We paid, and nobody tidied up the code.',
    'A weekend of hacking, on us. Spirits are up, and so is the tech debt.',
  ], 'Someone wanted a weekend hackathon. We skipped it.'],
  hackathon_week: ['Someone wanted a week of hacking. We paid for it, and other work slowed.', 'Someone wanted a week of hacking. We said not this quarter.'],
  no_show: [[
    'Someone stopped coming in. We gave them time off.',
    'Someone\'s chair was empty. We checked in, and they\'re taking two weeks off.',
    'Someone went quiet and stayed home. We sent soup and gave them two weeks.',
  ], 'Someone stopped coming in. We docked their pay.', 'Someone stopped coming in. We said nothing.'],
  junior_overwhelmed: ['A junior was lost in the docs. They have a mentor now.', [
    'A junior was lost in the docs. We gave them a smaller task.',
    'A junior was in over their head. We found them something smaller.',
  ], 'A junior was lost in the docs. We left them to it.'],
  founder_burnout: ['A founder ran out of energy. They\'re taking four weeks off.', 'A founder ran out of energy. They pushed on, and it will catch up.'],
  enterprise_rfp: [[
    'A bank sent us 340 security questions. We put in a bid.',
    'A very long form came from a bank. We filled it in and put in a bid.',
    'A bank wants to know everything about our security. We\'re bidding.',
  ], 'A bank sent us 340 security questions. We passed.'],
  pet_request: ['Someone asked to bring their dog on Fridays. We said yes.', [
    'Someone asked to bring their dog on Fridays. We said no.',
    'Someone wants dog Fridays. We said no, and they\'re disappointed.',
    'Someone promised the dog would behave on Fridays. We still said no.',
  ]],
  onprem_bank: ['A bank wanted us on its own servers. We took the job, and it slows us down.', 'A bank wanted us on its own servers. We said no.'],
  investor_demo_day: ['Our investors are holding a demo day. We\'re pitching.', 'Our investors are holding a demo day. We\'re skipping it.'],
  cover_sheets: ['Reports have a new cover sheet. Everyone has to use it, and it takes longer.', 'Reports have a new cover sheet. We lost the memo.'],
  the_stapler: ['Someone had their own red stapler. We took it away.', 'Someone has their own red stapler. We let them keep it.'],
  // In the kitchen
  coffee_machine_broke: ['The coffee machine died. We bought a better one.', 'The coffee machine died. We paid to have it fixed.', 'The coffee machine died. We\'re living without it.'],
  coffee_wanted: ['The team wanted a coffee machine. We bought one.', [
    'The team wanted a coffee machine. We said not yet.',
    'The team asked for real coffee. We said not yet, and they noticed.',
    'A French press turned up. We took the hint, but didn\'t buy a machine.',
  ]],
  coffee_wanted_corner: ['The office coffee got a one-star review. We bought a machine.', [
    'The office coffee got a one-star review. We changed nothing.',
    'Someone gave the office coffee one star. We\'re not buying a machine yet.',
    'There\'s a one-star review on the water cooler. The coffee stays the same.',
  ]],
  printer_jam: [null, 'The printer jammed again. We paid someone to fix it.', 'The printer jammed again. We print less, and some work takes longer.'],
  // On the whiteboard
  pivot_pitch: ['Someone wanted to pivot. We dropped our weakest product.', 'Someone wanted to pivot. We stayed on course.'],
};
const wordings = (e) => [QUIET_CAPTIONS[e.eventId]?.[e.choice] ?? []].flat();
// An event's line in its first wording, or null when it has none. Asking moves no turn on.
export const quietCaption = (e) => wordings(e)[0] ?? null;
// The line an event says this time, or null. turns: a Map that counts them, by event and choice.
export function nextQuietCaption(e, turns) {
  const list = wordings(e), key = `${e.eventId} ${e.choice}`, n = turns.get(key) ?? 0;
  if (!list.length) return null;
  turns.set(key, n + 1);
  return list[n % list.length];
}
