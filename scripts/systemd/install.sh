#!/usr/bin/env bash
# Installs the machine's systemd user units and starts their timers: auto CI (scripts/auto-ci.sh, with
# its own worktree of this repo), the other upkeep timers, the owner dashboard and the PR watcher.
# Run it from the shared checkout: the shared-sync timer keeps that checkout fast-forwarded when it's idle.
# The services take the lane limits (scripts/tools/lane-limits.sh): a low CPUWeight in the unit files,
# and in a drop-in written here a low IOWeight and one half of the processor, as both the unit's limit and
# its processes' affinity, which follows a browser into a scope of its own.
# Usage: scripts/systemd/install.sh            install (or update) and start
#        scripts/systemd/install.sh --remove   stop, disable and remove the units (the worktree stays)
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
UNITS="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
if [ "${1:-}" = --remove ]; then
  systemctl --user disable --now hitl-main-guard.timer hitl-auto-ci.timer hitl-tmp-clean.timer hitl-shared-sync.timer hitl-feature-media.timer hitl-changelog.timer hitl-cleanup.timer hitl-dashboard.service hitl-pr-watch.service 2>/dev/null || true
  rm -f "$UNITS/hitl-shared-sync.service" "$UNITS/hitl-shared-sync.timer" "$UNITS/hitl-changelog.service" "$UNITS/hitl-changelog.timer" "$UNITS/hitl-feature-media.service" "$UNITS/hitl-feature-media.timer" "$UNITS/hitl-main-guard.service" "$UNITS/hitl-main-guard.timer" "$UNITS/hitl-auto-ci.service" "$UNITS/hitl-auto-ci.timer" "$UNITS/hitl-tmp-clean.service" "$UNITS/hitl-tmp-clean.timer" "$UNITS/hitl-dashboard.service" "$UNITS/hitl-pr-watch.service" "$UNITS/hitl-cleanup.service" "$UNITS/hitl-cleanup.timer"
  rm -rf "$UNITS/hitl-dashboard.service.d"
  rm -rf "$UNITS/hitl-main-guard.service.d"
  for f in "$HERE"/hitl-*.service; do
    d="$UNITS/$(basename "$f").d"
    rm -f "$d/limits.conf"
    rmdir "$d" 2>/dev/null || true
  done
  systemctl --user daemon-reload
  echo "units removed"
  exit 0
fi
mkdir -p "$UNITS"
# The main guard runs when a release is cut (scripts/release.sh), not on a timer: a leftover timer is removed.
systemctl --user disable --now hitl-main-guard.timer 2>/dev/null || true
rm -f "$UNITS/hitl-main-guard.timer" "$UNITS/hitl-main-guard.service"
rm -rf "$UNITS/hitl-main-guard.service.d"
shared="$(cd "$HERE/../.." && pwd)"
# Auto CI's worktree of the shared checkout, detached at origin/main.
AUTO="$HOME/.cache/hitl-ci/auto/worktree"
if [ ! -d "$AUTO" ]; then
  mkdir -p "$(dirname "$AUTO")"
  git -C "$shared" fetch -q origin main
  git -C "$shared" worktree add -q --detach "$AUTO" origin/main
fi
(cd "$AUTO" && { npm ls --depth=0 >/dev/null 2>&1 || npm ci --no-audit --no-fund; })
install -m 644 "$HERE/hitl-auto-ci.service" "$HERE/hitl-auto-ci.timer" "$HERE/hitl-tmp-clean.service" "$HERE/hitl-tmp-clean.timer" "$HERE/hitl-shared-sync.service" "$HERE/hitl-shared-sync.timer" "$HERE/hitl-feature-media.service" "$HERE/hitl-feature-media.timer" "$HERE/hitl-changelog.service" "$HERE/hitl-changelog.timer" "$HERE/hitl-cleanup.service" "$HERE/hitl-cleanup.timer" "$UNITS/"
# The owner dashboard binds this machine's private address on its default route (HITL_DASH_HOST
# overrides it), checked by the dashboard's own rule: one private address, never a wildcard.
install -m 644 "$HERE/hitl-dashboard.service" "$HERE/hitl-pr-watch.service" "$UNITS/"
dash_host="${HITL_DASH_HOST:-$(ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p')}"
if ! node -e "import('$HERE/../dashboard/lib.mjs').then((m) => process.exit(m.bindAllowed(process.argv[1]) ? 0 : 1))" "$dash_host"; then
  echo "install: '$dash_host' isn't one private address; the dashboard binds 127.0.0.1 instead" >&2
  dash_host=127.0.0.1
fi
mkdir -p "$UNITS/hitl-dashboard.service.d"
printf '[Service]\nEnvironment=HITL_DASH_HOST=%s\n' "$dash_host" >"$UNITS/hitl-dashboard.service.d/host.conf"
half="$("$HERE/../tools/lane-limits.sh" cpus)"
for f in "$HERE"/hitl-*.service; do
  d="$UNITS/$(basename "$f").d"
  mkdir -p "$d"
  { printf '[Service]\nIOWeight=10\n'
    [ -z "$half" ] || printf 'AllowedCPUs=%s\nCPUAffinity=%s\n' "$half" "$half"
  } >"$d/limits.conf"
done
systemctl --user daemon-reload
systemctl --user enable --now hitl-auto-ci.timer hitl-tmp-clean.timer hitl-shared-sync.timer hitl-feature-media.timer hitl-changelog.timer hitl-cleanup.timer hitl-dashboard.service hitl-pr-watch.service
# Affinity is set as a process starts, so the services that stay up start again.
systemctl --user restart hitl-dashboard.service hitl-pr-watch.service
# A service in the middle of a run is not restarted: it is limited and its processes pinned where they are.
for f in "$HERE"/hitl-*.service; do
  u="$(basename "$f")"
  case "$(systemctl --user show -p ActiveState --value "$u")" in
    active | activating) "$HERE/../tools/lane-limits.sh" apply "$u" || echo "install: could not limit the running $u" >&2 ;;
  esac
done
echo "owner dashboard: http://$dash_host:${HITL_DASH_PORT:-8790}/"
systemctl --user list-timers 'hitl-*' --no-pager
