// `--help` or `-h` for a check whose usage is its leading comment block: prints it and exits, before
// the check starts anything.
import { readFileSync } from 'node:fs';

export const headerComment = (source) => {
  const lines = source.split('\n');
  if (lines[0].startsWith('#!')) lines.shift();
  const end = lines.findIndex((l) => !l.startsWith('//'));
  return lines.slice(0, end < 0 ? lines.length : end).map((l) => l.replace(/^\/\/ ?/, '')).join('\n');
};

export function printHelp(url, argv = process.argv.slice(2)) {
  if (!argv.includes('--help') && !argv.includes('-h')) return;
  console.log(headerComment(readFileSync(new URL(url), 'utf8')));
  process.exit(0);
}
