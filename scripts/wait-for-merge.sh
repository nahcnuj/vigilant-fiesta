#!/usr/bin/env bash
# Wait for an approved PR to merge, then reconcile post-merge CI/CD.
#
# GITHUB_TOKEN merges do not create `push`-triggered workflow runs, and native
# auto-merge can land long after approval. Poll until the PR is merged, then
# dispatch any workflow that has not yet run for the resulting main HEAD.
set -euo pipefail

GH_REPO="${GH_REPO:?GH_REPO must be set}"
PR_NUMBER="${PR_NUMBER:?PR_NUMBER must be set}"
HEAD_SHA="${HEAD_SHA:?HEAD_SHA must be set}"
WAIT_INTERVAL="${WAIT_INTERVAL:-20}"
WAIT_TIMEOUT_SECONDS="${WAIT_TIMEOUT_SECONDS:-5400}"
RECONCILE_SCRIPT="${RECONCILE_SCRIPT:-$(dirname "$0")/post-merge-ci-cd.sh}"

merged_by_token() {
  case "$1" in
    github-actions\[bot\]|app/github-actions|github-actions) return 0 ;;
    *) return 1 ;;
  esac
}

deadline=$((SECONDS + WAIT_TIMEOUT_SECONDS))
while true; do
  if [ "$SECONDS" -ge "$deadline" ]; then
    echo "Timed out waiting for PR #${PR_NUMBER} to merge; nothing dispatched." >&2
    exit 0
  fi

  if ! pr_json="$(gh api "repos/$GH_REPO/pulls/$PR_NUMBER")"; then
    echo "Could not read PR #${PR_NUMBER} state; retrying in ${WAIT_INTERVAL}s..." >&2
    sleep "$WAIT_INTERVAL"
    continue
  fi

  merged="$(printf '%s' "$pr_json" | jq -r .merged)"
  merged_by="$(printf '%s' "$pr_json" | jq -r '.merged_by.login // ""')"
  state="$(printf '%s' "$pr_json" | jq -r .state)"
  head="$(printf '%s' "$pr_json" | jq -r .head.sha)"

  if [ "$merged" = "true" ]; then
    if ! merged_by_token "$merged_by"; then
      echo "PR #${PR_NUMBER} was merged by ${merged_by}; push already triggered workflows, skipping dispatch."
      exit 0
    fi
    echo "PR #${PR_NUMBER} was merged by GITHUB_TOKEN (${merged_by}); reconciling main..."
    bash "$RECONCILE_SCRIPT"
    exit 0
  fi

  if [ "$state" != "open" ]; then
    echo "PR #${PR_NUMBER} is ${state} (not merged); skipping dispatch."
    exit 0
  fi

  if [ "$head" != "$HEAD_SHA" ]; then
    echo "PR #${PR_NUMBER} head moved to ${head}; approved commit ${HEAD_SHA} is no longer current, skipping."
    exit 0
  fi

  echo "Waiting for auto-merge of PR #${PR_NUMBER}..."
  sleep "$WAIT_INTERVAL"
done
