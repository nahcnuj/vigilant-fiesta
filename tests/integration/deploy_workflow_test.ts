/**
 * Structural regression tests for issue #134 ("Skipped deploy job").
 *
 * PR CI completions used to trigger `Deploy Pages` via `workflow_run` and then
 * skip its job with an `if`, and merges performed by auto-merge with
 * GITHUB_TOKEN never emitted `push` (nor triggered CI on main).
 */
import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.203.0/testing/asserts.ts";
import { parse } from "https://deno.land/std@0.203.0/yaml/mod.ts";

interface WorkflowStep {
  id?: string;
  name?: string;
  uses?: string;
  if?: string;
  run?: string;
  with?: Record<string, unknown>;
  env?: Record<string, unknown>;
}

interface WorkflowJob {
  if?: string;
  needs?: string | string[];
  "runs-on"?: string;
  environment?: { name?: string };
  steps?: WorkflowStep[];
  with?: Record<string, unknown>;
  uses?: string;
}

interface WorkflowDoc {
  on: Record<string, unknown>;
  permissions?: Record<string, string>;
  concurrency?: { group?: string; "cancel-in-progress"?: boolean };
  jobs: Record<string, WorkflowJob>;
}

const readWorkflow = async (name: string): Promise<WorkflowDoc> => {
  const url = new URL(`../../.github/workflows/${name}`, import.meta.url);
  return parse(await Deno.readTextFile(url)) as WorkflowDoc;
};

Deno.test("deploy-pages: triggers only on main push and workflow_dispatch (never PR CI)", async () => {
  const wf = await readWorkflow("deploy-pages.yml");
  assertEquals(Object.keys(wf.on).sort(), ["push", "workflow_dispatch"]);
  assertEquals(wf.on.push, { branches: ["main"] });
});

Deno.test("deploy-pages: job and steps never skip a triggered run", async () => {
  const wf = await readWorkflow("deploy-pages.yml");
  const job = wf.jobs.deploy;
  assert(job, "deploy job must exist");
  assertEquals(job.if, undefined, "job-level if would mark the job skipped");
  assertEquals(job.environment?.name, "github-pages");
  assertEquals(wf.concurrency, {
    group: "pages",
    "cancel-in-progress": false,
  });

  const steps = job.steps ?? [];
  assert(steps.length > 0, "deploy job must have steps");
  for (const step of steps) {
    assertEquals(
      step.if,
      undefined,
      `step ${
        step.name ?? step.uses ?? step.id
      } must not be conditionally skipped`,
    );
  }
});

Deno.test("deploy-pages: verifies, builds, and stages main like CI before deploying", async () => {
  const wf = await readWorkflow("deploy-pages.yml");
  const ci = await readWorkflow("ci.yml");
  const steps = wf.jobs.deploy.steps ?? [];
  const usesList = steps.map((s) => s.uses ?? "");
  const runScripts = steps.map((s) => s.run ?? "").join("\n");

  const checkout = steps.find((s) => s.uses?.startsWith("actions/checkout@"));
  assert(checkout, "checkout step is required");
  assertEquals(checkout.with?.ref, "main");
  assert(usesList.some((u) => u.startsWith("denoland/setup-deno@")));

  for (const cmd of ["deno task check", "deno task test", "deno task build"]) {
    assert(
      runScripts.includes(cmd),
      `missing verification/build command: ${cmd}`,
    );
  }

  // Staging must match CI's site artifact layout exactly.
  const ciStage = (ci.jobs.build.steps ?? []).find((s) =>
    s.name === "Stage site"
  );
  const deployStage = steps.find((s) => s.name === "Stage site");
  assert(ciStage?.run && deployStage?.run, "Stage site step must exist");
  assertEquals(deployStage.run, ciStage.run);

  const uploadIdx = steps.findIndex((s) =>
    s.uses?.startsWith("actions/upload-pages-artifact@")
  );
  const deployIdx = steps.findIndex((s) =>
    s.uses?.startsWith("actions/deploy-pages@")
  );
  const lastRunIdx = steps.reduce(
    (acc, s, i) => (s.run ? i : acc),
    -1,
  );
  assert(
    uploadIdx > lastRunIdx,
    "build/test must run before uploading artifact",
  );
  assert(
    deployIdx > uploadIdx,
    "deploy-pages must run after upload-pages-artifact",
  );
  assertEquals(steps[uploadIdx].with?.path, "_site");
  assertEquals(steps[deployIdx].id, "deployment");
});

Deno.test("auto-merge: dispatches deploy-pages.yml on main after confirmed merge (incl. queued auto-merge)", async () => {
  const wf = await readWorkflow("auto-merge.yml");
  assertEquals(wf.permissions?.["actions"], "write");

  const job = wf.jobs["dispatch-pages"];
  assert(job, "dispatch-pages job must exist to cover GITHUB_TOKEN merges");
  const needs = Array.isArray(job.needs) ? job.needs : [job.needs];
  assert(needs.includes("enable"), "dispatch-pages must run after enable");
  assert(
    job.if?.includes("always()"),
    "dispatch-pages should not be skipped by enable outcome",
  );
  assert(job.if?.includes("review.state == 'approved'"));

  const runs = (job.steps ?? []).map((s) => s.run ?? "").join("\n");
  assert(runs.includes("MERGED"), "must verify the PR is actually merged");
  assert(
    runs.includes("gh workflow run deploy-pages.yml"),
    "must dispatch deploy-pages.yml via workflow_dispatch",
  );
  assert(
    runs.includes("--ref main"),
    "must dispatch on main to satisfy github-pages environment branch policy",
  );

  // post-merge-dispatch only fires on immediate merges and would double-dispatch.
  assertEquals(wf.jobs.enable?.with?.["post-merge-dispatch"], undefined);
});
