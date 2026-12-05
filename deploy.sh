#!/usr/bin/env bash
# Manual deploy: fetch main from GitHub, fast-forward, rebuild folio services.
# Same logic as folio-autodeploy.sh but runs as the invoking user (no systemd).
# The autodeploy timer does this automatically every 5min — use this to deploy now.
set -euo pipefail

REPO_DIR="$(cd "$(dirname "$0")" && pwd)"
REMOTE="${FOLIO_DEPLOY_REMOTE:-https://github.com/raffenit/Folio-Library-Server.git}"
BRANCH="${FOLIO_DEPLOY_BRANCH:-main}"
SERVICES="${FOLIO_DEPLOY_SERVICES:-folio webhook-server}"

cd "$REPO_DIR"

current_branch="$(git rev-parse --abbrev-ref HEAD)"
if [ "$current_branch" != "$BRANCH" ]; then
  echo "Checkout is on '$current_branch', not '$BRANCH'; refusing to deploy"
  exit 1
fi

git fetch --quiet "$REMOTE" "$BRANCH"
head="$(git rev-parse HEAD)"
upstream="$(git rev-parse FETCH_HEAD)"

if ! git diff --quiet HEAD --; then
  echo "Tracked files have local changes; not deploying"
  exit 1
fi
if [ "$head" != "$upstream" ]; then
  git merge --quiet --ff-only FETCH_HEAD || {
    echo "Local commits are not on GitHub $BRANCH; not deploying"
    exit 1
  }
  head="$(git rev-parse HEAD)"
  echo "Pulled $BRANCH at ${head:0:7}"
else
  echo "$BRANCH already at ${head:0:7}"
fi

echo "Rebuilding $SERVICES at ${head:0:7}"
# shellcheck disable=SC2086
APP_GIT_SHA="${head:0:7}" docker compose up -d --build $SERVICES
echo "Deployed ${head:0:7}"
