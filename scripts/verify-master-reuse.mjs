#!/usr/bin/env node
// Decides whether a master push may reuse the complete CI result of the pull request it squashed.
// Reuse needs evidence that the exact source and execution inputs were already validated:
// the pushed tree equals the tree that pull request CI checked out (its test merge commit), the
// pushed commit sits directly on that test merge's base, and the run passed complete validation on
// the same runner image within MAX_AGE_HOURS. Anything missing or unexpected means a full run.
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export const MAX_AGE_HOURS = 24;
export const EVIDENCE_ARTIFACT = "tested-source";
export const TEST_GATE_JOB = "🧪 Test";

function reject(reason) {
	return { reuse: false, reason };
}

export async function decideMasterReuse({ api, evidence, repo, sha, before, forced, imageVersion, now = new Date() }) {
	if (forced) return reject("The push was forced.");
	const pushed = await api(`/repos/${repo}/git/commits/${sha}`);
	if (pushed.parents.length !== 1) return reject("The pushed commit is not a single-parent squash commit.");
	const parent = pushed.parents[0].sha;
	if (before !== parent) return reject("The push added more than one commit.");
	const merged = (await api(`/repos/${repo}/commits/${sha}/pulls`)).filter((pr) => pr.merged_at && pr.merge_commit_sha === sha);
	if (merged.length !== 1) return reject("The pushed commit is not the merge commit of exactly one pull request.");
	const pr = merged[0];
	if (pr.head.repo?.full_name !== repo) return reject(`#${pr.number} came from a fork.`);
	const { workflow_runs: runs } = await api(`/repos/${repo}/actions/workflows/ci.yml/runs?event=pull_request&status=success&head_sha=${pr.head.sha}&per_page=20`);
	const reasons = [];
	for (const run of runs.toSorted((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))) {
		const why = await verifyRun({ api, evidence, repo, run, pr, pushed, parent, imageVersion, now });
		if (!why) return { reuse: true, reason: `#${pr.number} passed complete validation on this exact tree and base.`, run, pr };
		reasons.push(`run ${run.id}: ${why}`);
	}
	return reject(reasons.length ? `No reusable run for #${pr.number}. ${reasons.join(" ")}` : `#${pr.number} has no successful pull request CI run for its head.`);
}

async function verifyRun({ api, evidence, repo, run, pr, pushed, parent, imageVersion, now }) {
	if (run.conclusion !== "success" || run.head_sha !== pr.head.sha) return "it did not succeed on the merged head.";
	if (run.head_repository?.full_name !== repo) return "it ran on a fork.";
	if (now - Date.parse(run.updated_at) > MAX_AGE_HOURS * 3600_000) return `it finished more than ${MAX_AGE_HOURS} hours ago.`;
	const { jobs } = await api(`/repos/${repo}/actions/runs/${run.id}/jobs?filter=latest&per_page=100`);
	if (jobs.find((job) => job.name === TEST_GATE_JOB)?.conclusion !== "success") return "its merged coverage gate did not pass (draft-scoped or skipped).";
	const tested = await evidence(run);
	if (!tested) return "it has no tested-source evidence.";
	if (tested.full !== true) return "it ran draft-scoped validation.";
	if (tested.imageVersion !== imageVersion) return `it ran on runner image ${tested.imageVersion}, not ${imageVersion}.`;
	// The evidence only names the checked-out commit; its tree and parents come from GitHub itself.
	const merge = await api(`/repos/${repo}/git/commits/${tested.sha}`);
	const parents = merge.parents.map((p) => p.sha);
	if (parents.length !== 2 || parents[1] !== pr.head.sha) return "its checkout was not the test merge of the merged head.";
	if (parents[0] !== parent) return "it tested a different master base; another commit landed in between.";
	if (merge.tree.sha !== pushed.tree.sha) return "its tested tree differs from the pushed tree.";
	return null;
}

function github(token) {
	const headers = { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
	const api = async (path) => {
		const response = await fetch(`https://api.github.com${path}`, { headers });
		if (!response.ok) throw Error(`GitHub API ${path} returned ${response.status}`);
		return response.json();
	};
	const evidence = async (run) => {
		const { artifacts } = await api(`/repos/${process.env.GITHUB_REPOSITORY}/actions/runs/${run.id}/artifacts?name=${EVIDENCE_ARTIFACT}`);
		const artifact = artifacts.find((a) => !a.expired);
		if (!artifact) return null;
		const response = await fetch(artifact.archive_download_url, { headers });
		if (!response.ok) throw Error(`Evidence download returned ${response.status}`);
		const zip = join(mkdtempSync(join(tmpdir(), "reuse-")), "evidence.zip");
		writeFileSync(zip, Buffer.from(await response.arrayBuffer()));
		return JSON.parse(execFileSync("unzip", ["-p", zip, `${EVIDENCE_ARTIFACT}.json`], { encoding: "utf8" }));
	};
	return { api, evidence };
}

async function main() {
	const out = (line) => appendFileSync(process.env.GITHUB_OUTPUT, `${line}\n`);
	const summary = (text) => appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
	let decision;
	try {
		const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
		decision = await decideMasterReuse({ ...github(process.env.GITHUB_TOKEN), repo: process.env.GITHUB_REPOSITORY, sha: process.env.GITHUB_SHA, before: event.before, forced: event.forced, imageVersion: process.env.ImageVersion });
	} catch (error) {
		decision = reject(`Verification could not complete: ${error.message}`);
	}
	out(`reused=${decision.reuse}`);
	if (decision.reuse) {
		out(`run_id=${decision.run.id}`);
		summary(`## ♻️ Reused complete pull request validation\n\n${decision.reason}\n\nReused run: [${decision.run.id}](${decision.run.html_url}) for [#${decision.pr.number}](${decision.pr.html_url}). Heavy jobs are skipped on this push; dispatch the workflow manually for a complete master run.`);
	} else summary(`## 🧪 Complete master validation\n\n${decision.reason}`);
	console.log(decision.reason);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
