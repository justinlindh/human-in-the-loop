// The media repository's name, for the tools written in JavaScript: media-repo.sh holds it.
import { readFileSync } from 'node:fs';

export const MEDIA_SLUG = /^MEDIA_SLUG=(\S+)$/m.exec(readFileSync(new URL('./media-repo.sh', import.meta.url), 'utf8'))[1];
