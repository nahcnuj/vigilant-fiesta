/**
 * Structural regression tests for issue #136 ("CI job is not triggered against
 * push to main branch too").
 *
 * Auto-merge uses GITHUB_TOKEN, whose pushes do not create workflow runs for
 * `on: push` workflows. CI therefore needs `workflow_dispatch` and must be
 * dispatched on main once the approved PR has actually merged.
 */
import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.203.0/testing/asserts.ts";
import { parse } from "https://deno.land/std@0.203.0/yaml/mod.ts";

interface WorkflowStep {
  run?: string;
}

interface WorkflowJob {
  steps?: WorkflowStep[];
}

interface WorkflowDoc {
  on: Record<string, unknown>;
  jobs: Record<string, WorkflowJob>;
}

const readWorkflow = async (name: string): Promise<WorkflowDoc> => {
  const url = new URL(`../../.github/workflows/${name}`, import.meta.url);
  return parse(await Deno.readTextFile(url)) as WorkflowDoc;
};

Deno.test("ci: supports push, pull_request, and workflow_dispatch on main", async () => {
  const wf = await readWorkflow("ci.yml");
  assertEquals(Object.keys(wf.on).sort(), [
    "pull_request",
    "push",
    "workflow_dispatch",
  ]);
  assertEquals(wf.on.push, { branches: ["main"] });
  assertEquals(wf.on.pull_request, { branches: ["main"] });
  assert(wf.jobs.test && wf.jobs.build && wf.jobs.e2e, "CI jobs must exist");
});

Deno.test("auto-merge: dispatches ci.yml on main after confirmed merge", async () => {
  const wf = await readWorkflow("auto-merge.yml");
  const job = wf.jobs["dispatch-pages"];
  assert(job, "post-merge dispatch job must exist");
  const runs = (job.steps ?? []).map((s) => s.run ?? "").join("\n");
  assert(runs.includes("MERGED"), "must confirm the PR has merged");
  assert(
    runs.includes("gh workflow run ci.yml"),
    "must dispatch ci.yml after auto-merge",
  );
  assert(
    runs.includes("--ref main"),
    "must dispatch ci.yml against main",
  );
});

Deno.test("auto-merge: dispatches only for GITHUB_TOKEN merges that suppress push", async () => {
  const wf = await readWorkflow("auto-merge.yml");
  const job = wf.jobs["dispatch-pages"];
  assert(job, "post-merge dispatch job must exist");
  const runs = (job.steps ?? []).map((s) => s.run ?? "").join("\n");

  // CI and Pages deploy must both run on main after a GITHUB_TOKEN merge.
  assert(
    runs.includes("gh workflow run ci.yml") &&
      runs.includes("gh workflow run deploy-pages.yml"),
    "must dispatch both ci.yml and deploy-pages.yml",
  );

  // Human or GitHub App merges already emit `push` and trigger `on: push` in
  // both workflows; dispatching there too would run CI and Deploy Pages twice.
  assert(
    runs.includes("mergedBy"),
    "must inspect mergedBy to distinguish GITHUB_TOKEN merges",
  );
  assert(
    runs.includes("github-actions[bot]"),
    "must dispatch only when mergedBy is github-actions[bot] (GITHUB_TOKEN)",
  );
});
