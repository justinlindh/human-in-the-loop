// Waits for a condition a child process brings about. The ceiling is far above what an idle machine needs,
// so a busy one does not fail a test; a passing wait ends as soon as the condition holds.
export async function until(cond, ms = 30000) {
  const end = Date.now() + ms;
  while (!cond() && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
}
