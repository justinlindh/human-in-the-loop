// The company's color on what belongs to it. Some of the people who work there wear a plain shirt in it or
// drink from a mug in it (look.js picks who); the founders keep the clothes they were chosen in, and whoever
// only applies has none of it.
//
// inCompanyColor(person, state) -> the person, with the color in their appearance if they may have it

export function inCompanyColor(person, state) {
  const color = state?.founding?.logoColor;
  // An applicant has everything a colleague has, a hiredWeek too, but isn't on the staff.
  if (!color || !person || person.founder || !state.staff?.some((s) => s.id === person.id)) return person;
  return { ...person, appearance: { ...person.appearance, company: color } };
}
