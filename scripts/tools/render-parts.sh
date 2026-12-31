# shellcheck shell=bash
# The parts of the `render-checks` step, as `render_parts`: quoted name=command words for
# scripts/lib/run-parallel.sh. Sourced by scripts/ci-local.sh and scripts/release-precheck.sh from
# inside the tree under test.
# The least free graphics memory (MiB) the parts run on one at a time. loop and standup-live open four
# browsers each, so it has to hold one such part.
render_serial_mb=2000
render_parts="'clip=node blender/checks/clip.mjs --plain --split' 'clip-rig=node blender/checks/clip.mjs --rig --split' 'standup=node blender/checks/standup.mjs'"
# loop: staged decision moments play through the real game loop while the game is frozen.
[ -f blender/checks/loop.mjs ] && render_parts+=" 'loop=node blender/checks/loop.mjs'"
[ "${CI_SKIP_SWEEP:-}" = 1 ] || render_parts+=" 'sweep=node blender/checks/sweep.mjs --gpu --out shots/sweep'"
