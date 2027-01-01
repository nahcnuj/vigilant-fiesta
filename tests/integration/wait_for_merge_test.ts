/** Integration: waiting for an approved PR to merge reconciles post-merge CI/CD. */
import {
  assertEquals,
  assertStringIncludes,
} from "https://deno.land/std@0.203.0/testing/asserts.ts";

const APPROVED_SHA = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

const FAKE_GH = `#!/usr/bin/env bash
set -euo pipefail
printf '%s\\n' "$*" >> "$GH_CALL_LOG"
if [ "$1" = "api" ] && [[ "$2" == */pulls/* ]]; then
  index_file="\${FAKE_STATE_DIR}/poll"
  index="$(cat "$index_file" 2>/dev/null || printf '0')"
  index=$((index + 1))
  printf '%s' "$index" > "$index_file"
  states=(\${FAKE_PR_STATES})
  state="\${states[$((index - 1))]}"
  if [ -z "$state" ]; then state="\${states[\${#states[@]} - 1]}"; fi
  printf '%s' "$state"
  exit 0
fi
echo "unexpected gh invocation: $*" >&2
exit 1
`;

const FAKE_RECONCILE = `#!/usr/bin/env bash
set -euo pipefail
printf 'reconcile\\n' >> "$GH_CALL_LOG"
`;

interface Scenario {
  name: string;
  prStates: string[];
  expectedReconciles: number;
  timeoutSeconds?: number;
}

const prState = (
  merged: boolean,
  mergedBy: string,
  state: string,
  head = APPROVED_SHA,
) =>
  JSON.stringify({
    merged,
    merged_by: mergedBy === "" ? null : { login: mergedBy },
    state,
    head: { sha: head },
  });

async function runScenario(scenario: Scenario) {
  const dir = await Deno.makeTempDir({ prefix: "wait-for-merge-" });
  try {
    const stateDir = `${dir}/state`;
    await Deno.mkdir(stateDir);
    const log = `${dir}/calls.log`;
    await Deno.writeTextFile(`${dir}/gh`, FAKE_GH);
    await Deno.chmod(`${dir}/gh`, 0o755);
    await Deno.writeTextFile(`${dir}/reconcile.sh`, FAKE_RECONCILE);
    await Deno.chmod(`${dir}/reconcile.sh`, 0o755);

    const command = new Deno.Command("bash", {
      args: ["scripts/wait-for-merge.sh"],
      env: {
        PATH: `${dir}:${Deno.env.get("PATH") ?? ""}`,
        GH_CALL_LOG: log,
        GH_REPO: "nahcnuj/vigilant-fiesta",
        PR_NUMBER: "182",
        HEAD_SHA: APPROVED_SHA,
        FAKE_STATE_DIR: stateDir,
        FAKE_PR_STATES: scenario.prStates.join(" "),
        RECONCILE_SCRIPT: `${dir}/reconcile.sh`,
        WAIT_INTERVAL: "0",
        WAIT_TIMEOUT_SECONDS: String(scenario.timeoutSeconds ?? 5),
      },
      stdout: "piped",
      stderr: "piped",
    });
    const output = await command.output();
    const stderr = new TextDecoder().decode(output.stderr);
    const stdout = new TextDecoder().decode(output.stdout);
    assertEquals(
      output.code,
      0,
      `${scenario.name}: script failed: ${stderr}\n${stdout}`,
    );

    const calls = (await Deno.readTextFile(log).catch(() => "")).trim().split(
      "\n",
    );
    const reconciles = calls.filter((line) => line === "reconcile").length;
    assertEquals(
      reconciles,
      scenario.expectedReconciles,
      `${scenario.name}: unexpected reconcile count\n${stdout}\n${stderr}`,
    );
    if (scenario.expectedReconciles > 0) {
      assertStringIncludes(
        calls.join("\n"),
        "api repos/nahcnuj/vigilant-fiesta/pulls/182",
      );
    }
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
}

const scenarios: Scenario[] = [
  {
    name: "GITHUB_TOKEN マージを待ってから reconcile する",
    prStates: [
      prState(false, "", "open"),
      prState(true, "github-actions[bot]", "closed"),
    ],
    expectedReconciles: 1,
  },
  {
    name: "GitHub App マージでは push が起きるため reconcile しない",
    prStates: [prState(true, "conahcnuj[bot]", "closed")],
    expectedReconciles: 0,
  },
  {
    name: "承認後に head が進んだら reconcile しない",
    prStates: [prState(false, "", "open", "b".repeat(40))],
    expectedReconciles: 0,
  },
  {
    name: "マージせずクローズされたら reconcile しない",
    prStates: [prState(false, "", "closed")],
    expectedReconciles: 0,
  },
  {
    name: "マージ待ちがタイムアウトしたら reconcile しない",
    prStates: [prState(false, "", "open")],
    expectedReconciles: 0,
    timeoutSeconds: 0,
  },
];

for (const scenario of scenarios) {
  Deno.test(`wait-for-merge: ${scenario.name}`, async () => {
    await runScenario(scenario);
  });
}
