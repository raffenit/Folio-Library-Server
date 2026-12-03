#!/usr/bin/env bash
# Pull main from GitHub and rebuild Folio when it moved. Run by
# folio-autodeploy.timer as root (docker needs it); git runs as the
# checkout's owner. Install with: sudo deploy/install-autodeploy.sh
set -euo pipefail

REPO_DIR="${FOLIO_REPO_DIR:-$(cd "$(dirname "$0")/.." && pwd)}"
REMOTE="${FOLIO_DEPLOY_REMOTE:-https://github.com/raffenit/Folio-Library-Server.git}"
BRANCH="${FOLIO_DEPLOY_BRANCH:-main}"
SERVICES="${FOLIO_DEPLOY_SERVICES:-folio webhook-server}"
STATE_DIR="${STATE_DIRECTORY:-/var/lib/folio-autodeploy}"
DOCKER="${DOCKER:-docker}"

OWNER="$(stat -c %U "$REPO_DIR")"
OWNER_HOME="$(getent passwd "$OWNER" | cut -d: -f6)"
as_owner() {
  if [ "$(id -un)" = "$OWNER" ]; then "$@"; else runuser -u "$OWNER" -- env HOME="$OWNER_HOME" "$@"; fi
}
git_repo() { as_owner git -C "$REPO_DIR" "$@"; }

mkdir -p "$STATE_DIR"
exec 9>"$STATE_DIR/lock"
flock -n 9 || { echo "Another deploy is running"; exit 0; }

current_branch="$(git_repo rev-parse --abbrev-ref HEAD)"
if [ "$current_branch" != "$BRANCH" ]; then
  echo "Checkout is on '$current_branch', not '$BRANCH'; skipping"
  exit 0
fi

git_repo fetch --quiet "$REMOTE" "$BRANCH"
head="$(git_repo rev-parse HEAD)"
upstream="$(git_repo rev-parse FETCH_HEAD)"
deployed="$(cat "$STATE_DIR/deployed-sha" 2>/dev/null || true)"

if [ "$head" = "$upstream" ] && [ "$head" = "$deployed" ]; then
  exit 0
fi

# Docker builds from the working tree, so only deploy exactly what GitHub has.
if ! git_repo diff --quiet HEAD --; then
  echo "Tracked files have local changes; not deploying ${upstream:0:7}"
  exit 1
fi
if [ "$head" != "$upstream" ]; then
  git_repo merge --quiet --ff-only FETCH_HEAD || true
  head="$(git_repo rev-parse HEAD)"
  if [ "$head" != "$upstream" ]; then
    echo "Local commits are not on GitHub $BRANCH; not deploying"
    exit 1
  fi
  echo "Pulled $BRANCH at ${head:0:7}"
fi

echo "Rebuilding $SERVICES at ${head:0:7}"
cd "$REPO_DIR"
# shellcheck disable=SC2086
APP_GIT_SHA="${head:0:7}" $DOCKER compose up -d --build $SERVICES
echo "$head" > "$STATE_DIR/deployed-sha"
echo "Deployed ${head:0:7}"
