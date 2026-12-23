// What meaning is, and what would bring it back for one person: only things this company can give them now.
export function meaningHelp(s, p) {
  const others = s.staff.filter((x) => x.id !== p.id);
  const mentored = (junior) => others.some((m) => m.assignment.type === 'mentor' && m.assignment.targetId === junior.id);
  const ways = [];
  if (p.seniority === 'junior') {
    if (others.some((x) => x.seniority !== 'junior')) ways.push('having a mentor');
  } else if (p.assignment.type === 'mentor' || others.some((x) => x.seniority === 'junior' && !mentored(x))) ways.push('mentoring a junior');
  if (p.seniority === 'senior') ways.push('a hard problem');
  if (s.projects.some((j) => j.kind === 'craft')) ways.push('the craft project');
  if (s.policies?.sabbatical) ways.push('a sabbatical');
  const what = 'Why they still do this. Low, they coast, and may burn out or quit.';
  if (!ways.length) return what;
  const list = ways.length > 1 ? `${ways.slice(0, -1).join(', ')} or ${ways.at(-1)}` : ways[0];
  return `${what} Helps: ${list}.`;
}
