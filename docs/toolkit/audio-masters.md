---
tool: `audio-masters-9` release plus the add-on sets on the media repository's `audio-masters` branch
section: models
who: audio
---
Lossless FLAC masters of every shipped audio file, with manifests mapping each to its shipped file with SHA-256 checksums. Re-encode from these, never from `public/audio/`.

The full set is the GitHub release `audio-masters-9` plus every add-on, later entries winning. An add-on is a folder `audio-masters-<n>/` (n from 10) on the `audio-masters` branch of `justinlindh/human-in-the-loop-media`, holding only the masters that are new or changed since the sets before it, and its `manifest.json`. No further full archive is released. The audio lane builds one with `masters_release.py`, checks the full set against `public/audio/` with `masters_check.py`, and publishes it with `scripts/tools/media-repo.sh publish audio-masters`.

Music beds (everything under `public/audio/music/` and `public/audio/music_night/`) ship at `libopus -b:a 64k` for `.ogg` and `aac -b:a 96k` for `.m4a`, encoded from the masters at 48 kHz stereo with no trim or gain, so loop points and loudness are the master's. The audio lane's `music_reencode.py REPO` redoes every music bed at these rates (`--check96` re-encodes at the older 96k/128k rates to prove each source). New music goes through the same settings; stingers, sfx, ui and voice keep their own.
