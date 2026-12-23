---
tool: `scripts/reels/readme.sh <capture out dir>`
section: pr
covers: scripts/reels/readme.sh
---
The video lane's last step for the README's pictures: run `npm run capture -- --group readme --out <dir>`, then this on `<dir>`. It crops and encodes the four stills and the office loop (animated WebP) into `docs/readme/` and prints their sizes.
