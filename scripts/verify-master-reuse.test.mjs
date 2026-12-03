import { test } from "node:test";
import assert from "node:assert/strict";
import { decideMasterReuse } from "./verify-master-reuse.mjs";

const repo = "owner/clipify";
const now = new Date("2026-12-03T12:00:00Z");

function world(change = {}) {
	const w = {
		pushed: { tree: { sha: "TREE" }, parents: [{ sha: "BASE" }] },
		merge: { tree: { sha: "TREE" }, parents: [{ sha: "BASE" }, { sha: "HEAD" }] },
		pulls: [{ number: 7, merged_at: "2026-12-03T11:00:00Z", merge_commit_sha: "SQUASH", head: { sha: "HEAD", repo: { full_name: repo } } }],
		runs: [{ id: 41, conclusion: "success", head_sha: "HEAD", head_repository: { full_name: repo }, updated_at: "2026-12-03T10:00:00Z" }],
		jobs: [{ name: "🧪 Test", conclusion: "success" }],
		tested: { sha: "MERGE", full: true, imageVersion: "20261201.1" },
		...change,
	};
	const api = async (path) => {
		if (path.endsWith("/git/commits/SQUASH")) return w.pushed;
		if (path.endsWith("/git/commits/MERGE")) return w.merge;
		if (path.endsWith("/commits/SQUASH/pulls")) return w.pulls;
		if (path.includes("/workflows/ci.yml/runs?")) return { workflow_runs: w.runs };
		if (path.includes("/runs/41/jobs")) return { jobs: w.jobs };
		throw Error(`unexpected ${path}`);
	};
	return { api, evidence: async () => w.tested, repo, sha: "SQUASH", before: "BASE", forced: false, imageVersion: "20261201.1", now };
}

test("a squash of a fully validated, up-to-date pull request reuses its run", async () => {
	const decision = await decideMasterReuse(world());
	assert.equal(decision.reuse, true, decision.reason);
	assert.equal(decision.run.id, 41);
});

const rejected = {
	"a forced push": [{}, { forced: true }],
	"a push of several commits": [{}, { before: "OLDER" }],
	"a merge commit with two parents": [{ pushed: { tree: { sha: "TREE" }, parents: [{ sha: "BASE" }, { sha: "X" }] } }],
	"a commit not merged from a pull request": [{ pulls: [] }],
	"a fork pull request": [{ pulls: [{ number: 7, merged_at: "x", merge_commit_sha: "SQUASH", head: { sha: "HEAD", repo: { full_name: "fork/clipify" } } }] }],
	"no successful run": [{ runs: [] }],
	"a stale run": [{ runs: [{ id: 41, conclusion: "success", head_sha: "HEAD", head_repository: { full_name: repo }, updated_at: "2026-12-01T10:00:00Z" }] }],
	"a draft-scoped run without the coverage gate": [{ jobs: [{ name: "🧪 Test", conclusion: "skipped" }] }],
	"a run without evidence": [{ tested: null }],
	"draft-scoped evidence": [{ tested: { sha: "MERGE", full: false, imageVersion: "20261201.1" } }],
	"a different runner image": [{ tested: { sha: "MERGE", full: true, imageVersion: "20261124.2" } }],
	"another commit landed after the tested base": [{ merge: { tree: { sha: "TREE" }, parents: [{ sha: "OLDER" }, { sha: "HEAD" }] } }],
	"a tested merge of another head": [{ merge: { tree: { sha: "TREE" }, parents: [{ sha: "BASE" }, { sha: "OTHER" }] } }],
	"a different tested tree": [{ merge: { tree: { sha: "OTHER" }, parents: [{ sha: "BASE" }, { sha: "HEAD" }] } }],
};
for (const [name, [change, input = {}]] of Object.entries(rejected))
	test(`master runs complete validation after ${name}`, async () => {
		const decision = await decideMasterReuse({ ...world(change), ...input });
		assert.equal(decision.reuse, false);
		assert.ok(decision.reason.length > 0);
	});
