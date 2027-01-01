#!/usr/bin/env bash
# Reconcile post-merge CI/CD for the current main HEAD.
#
# PRs are merged with GITHUB_TOKEN, and GITHUB_TOKEN merges do not emit `push`
# events. Therefore `on: push` in ci.yml / deploy-pages.yml never fires for
# merges, and dispatch from the approval event is unreliable because the merge
# can land long after approval. This script is invoked periodically (and via
# workflow_dispatch) to start any workflow that has not yet run for main HEAD.
set -euo pipefail

GH_REPO="${GH_REPO:?GH_REPO must be set}"

sha="$(gh api "repos/$GH_REPO/commits/main" --jq .sha)"
echo "main HEAD is ${sha}"

dispatch_if_missing() {
  local workflow="$1"
  local runs_json has_run

  runs_json="$(gh api "repos/$GH_REPO/actions/workflows/$workflow/runs?head_sha=$sha&per_page=100")"
  has_run="$(printf '%s' "$runs_json" | jq -r --arg sha "$sha" \
    '[.workflow_runs[] | select(.head_sha == $sha and .head_branch == "main" and (.event == "push" or .event == "workflow_dispatch" or .event == "schedule"))] | length > 0')"

  if [ "$has_run" = "true" ]; then
    echo "${workflow} already has a run for ${sha}; skipping."
    return 0
  fi

  echo "Dispatching ${workflow} on main (${sha})..."
  gh workflow run "$workflow" --repo "$GH_REPO" --ref main
}

dispatch_if_missing ci.yml
dispatch_if_missing deploy-pages.yml
