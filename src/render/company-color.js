// The company's color on what belongs to it. Some of the people who work there wear a plain shirt in it or
// drink from a mug in it (look.js picks who); the founders keep the clothes they were chosen in, and whoever
// only applies has none of it.
//
// inCompanyColor(person, color) -> the person, with the color in their appearance if they may have it

export function inCompanyColor(person, color) {
  if (!color || !person || person.founder || person.hiredWeek == null) return person;
  return { ...person, appearance: { ...person.appearance, company: color } };
}
