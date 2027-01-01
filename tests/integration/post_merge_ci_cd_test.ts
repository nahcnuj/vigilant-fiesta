/** Integration: post-merge CI/CD reconciliation dispatches only missing main runs. */
import {
  assertEquals,
  assertStringIncludes,
} from "https://deno.land/std@0.203.0/testing/asserts.ts";

const MAIN_SHA = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const FAKE_GH = `#!/usr/bin/env bash
set -euo pipefail
printf '%s\\n' "$*" >> "$GH_CALL_LOG"
if [ "$1" = "api" ] && [[ "$2" == */commits/main ]]; then
  printf '%s\\n' "$FAKE_MAIN_SHA"
  exit 0
fi
if [ "$1" = "api" ] && [[ "$2" == *ci.yml/runs* ]]; then
  printf '%s\\n' "$FAKE_RUNS_CI"
  exit 0
fi
if [ "$1" = "api" ] && [[ "$2" == *deploy-pages.yml/runs* ]]; then
  printf '%s\\n' "$FAKE_RUNS_PAGES"
  exit 0
fi
if [ "$1" = "workflow" ] && [ "$2" = "run" ]; then
  exit 0
fi
echo "unexpected gh invocation: $*" >&2
exit 1
`;

interface Scenario {
  name: string;
  ciRuns: unknown[];
  pagesRuns: unknown[];
  expectedDispatches: string[];
}

const mainRun = (event: string, status = "completed") => ({
  head_branch: "main",
  head_sha: MAIN_SHA,
  event,
  status,
  conclusion: status === "completed" ? "success" : null,
});

async function runScenario(scenario: Scenario) {
  const dir = await Deno.makeTempDir({ prefix: "post-merge-ci-cd-" });
  try {
    const log = `${dir}/gh-calls.log`;
    await Deno.writeTextFile(`${dir}/gh`, FAKE_GH);
    await Deno.chmod(`${dir}/gh`, 0o755);

    const command = new Deno.Command("bash", {
      args: ["scripts/post-merge-ci-cd.sh"],
      env: {
        PATH: `${dir}:${Deno.env.get("PATH") ?? ""}`,
        GH_CALL_LOG: log,
        GH_TOKEN: "fake-token",
        GH_REPO: "nahcnuj/vigilant-fiesta",
        FAKE_MAIN_SHA: MAIN_SHA,
        FAKE_RUNS_CI: JSON.stringify({ workflow_runs: scenario.ciRuns }),
        FAKE_RUNS_PAGES: JSON.stringify({ workflow_runs: scenario.pagesRuns }),
      },
      stdout: "piped",
      stderr: "piped",
    });
    const output = await command.output();
    const stderr = new TextDecoder().decode(output.stderr);
    assertEquals(output.code, 0, `${scenario.name}: script failed: ${stderr}`);

    const calls = (await Deno.readTextFile(log)).trim().split("\n");
    const dispatches = calls
      .filter((line) => line.startsWith("workflow run "))
      .map((line) => line.split(" ")[2]);
    assertEquals(
      dispatches,
      scenario.expectedDispatches,
      `${scenario.name}: unexpected dispatches`,
    );
    for (const workflow of scenario.expectedDispatches) {
      assertStringIncludes(
        calls.join("\n"),
        `workflow run ${workflow} --repo nahcnuj/vigilant-fiesta --ref main`,
      );
    }
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
}

const scenarios: Scenario[] = [
  {
    name: "GITHUB_TOKEN マージ直後は両方を dispatch する",
    ciRuns: [],
    pagesRuns: [],
    expectedDispatches: ["ci.yml", "deploy-pages.yml"],
  },
  {
    name: "両方の完了済み run があれば何もしない",
    ciRuns: [mainRun("push")],
    pagesRuns: [mainRun("workflow_dispatch")],
    expectedDispatches: [],
  },
  {
    name: "in_progress の run があれば二重 dispatch しない",
    ciRuns: [mainRun("workflow_dispatch", "in_progress")],
    pagesRuns: [mainRun("push", "queued")],
    expectedDispatches: [],
  },
  {
    name: "片方だけ未実行なら不足側だけ dispatch する",
    ciRuns: [mainRun("push")],
    pagesRuns: [],
    expectedDispatches: ["deploy-pages.yml"],
  },
  {
    name:
      "定期実行の Deploy Pages が main HEAD で済んでいれば再 dispatch しない",
    ciRuns: [mainRun("push")],
    pagesRuns: [mainRun("schedule")],
    expectedDispatches: [],
  },
  {
    name: "PR の run と古い SHA の run は main の実行として数えない",
    ciRuns: [
      { ...mainRun("pull_request"), head_branch: "conahcnuj/177-LINE" },
      { ...mainRun("push"), head_sha: "b".repeat(40) },
    ],
    pagesRuns: [{
      ...mainRun("pull_request"),
      head_branch: "conahcnuj/177-LINE",
    }],
    expectedDispatches: ["ci.yml", "deploy-pages.yml"],
  },
];

for (const scenario of scenarios) {
  Deno.test(`post-merge CI/CD: ${scenario.name}`, async () => {
    await runScenario(scenario);
  });
}
