---
tool: `scripts/tools/media-repo.sh slug | url <branch> <path> | list <branch> | get <branch> <dir> <path>... | publish <branch> <message> <dir>`
section: pr
who: all
covers: scripts/tools/media-repo.sh scripts/tools/media-repo.mjs
---
The `pr-media` and `feature-media` branches live in the public repository `justinlindh/human-in-the-loop-media`, under the same names and paths, so the game's repository stays small. This helper is the only thing that names that repository or writes to it; `pr-media.sh`, `feature-media/publish.sh` and the changelog tools go through it, and JavaScript tools import the name from `media-repo.mjs`. Never fetch or push those branches in the game's repository (the pre-push hook refuses the push).

The repository's `golden` branch holds the golden reference pictures, named by hash (`blender/checks/golden-refs.mjs`). `get` writes the named files of a branch to `<dir>`, downloading only those.

`publish` commits every file under `<dir>`, at its relative path, adding or replacing, and exits 0 only when the branch holds them. It works in a bare, shallow, blobless repository at `~/.cache/hitl-ci/media.git` and builds the commit with git's plumbing: no checkout, and nothing already on a branch is downloaded. Lanes publishing at once take turns through a lock, and a rejected push is redone on the new tip. A branch that does not exist is an error unless `HITL_MEDIA_CREATE=1`. To try it, publish to a throwaway branch (`HITL_MEDIA_CREATE=1`) and delete it after. `HITL_MEDIA_REMOTE` and `HITL_MEDIA_DIR` point it elsewhere for tests. Exit 0, 1 on failure, 2 on bad arguments.
