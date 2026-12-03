#!/usr/bin/env node
// Merge train: keeps at most one auto-merge pull request updated with master and validating at a
// time, so complete CI runs for one candidate instead of every behind PR at once.
// Each run either waits for the PR already in flight or updates the oldest behind candidate.
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const QUERY = `query($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    pullRequests(states: OPEN, baseRefName: "master", first: 100, orderBy: { field: CREATED_AT, direction: ASC }) {
      nodes { number createdAt isDraft headRefOid autoMergeRequest { enabledAt } headRepository { nameWithOwner }
        commits(last: 1) { nodes { commit { statusCheckRollup { state } } } } }
    }
  }
}`;

// prs: open master PRs oldest first, each with { number, draft, autoMerge, sameRepo, behind, checks }.
// checks is the head commit's rollup state: PENDING/EXPECTED while validation is still running.
export function chooseTrainAction(prs) {
	const queued = prs.filter((pr) => pr.autoMerge && !pr.draft && pr.sameRepo);
	const inFlight = queued.find((pr) => !pr.behind && ["PENDING", "EXPECTED"].includes(pr.checks));
	if (inFlight) return { action: "wait", pr: inFlight, reason: `#${inFlight.number} is up to date and still validating.` };
	const candidates = queued.filter((pr) => pr.behind);
	if (!candidates.length) return { action: "none", reason: "No auto-merge pull request is behind master." };
	return { action: "update", candidates, reason: `#${candidates[0].number} is the oldest auto-merge pull request behind master.` };
}

function github(token) {
	const headers = { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
	return async (path, { method = "GET", body } = {}) => {
		const response = await fetch(`https://api.github.com${path}`, { method, headers, body: body && JSON.stringify(body) });
		const json = await response.json().catch(() => ({}));
		return { status: response.status, json };
	};
}

async function main() {
	const summary = (text) => process.env.GITHUB_STEP_SUMMARY && appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
	const repo = process.env.GITHUB_REPOSITORY;
	const [owner, name] = repo.split("/");
	if (!process.env.MERGE_TRAIN_TOKEN) {
		// GITHUB_TOKEN pushes start no workflows, so an update made with it would leave the PR without checks.
		console.log("::warning::Merge train is idle: add the MERGE_TRAIN_APP_CLIENT_ID variable and MERGE_TRAIN_APP_PRIVATE_KEY secret.");
		return;
	}
	const api = github(process.env.MERGE_TRAIN_TOKEN);
	const graph = await api("/graphql", { method: "POST", body: { query: QUERY, variables: { owner, name } } });
	if (graph.status !== 200 || graph.json.errors) throw Error(`PR query failed: ${JSON.stringify(graph.json.errors ?? graph.status)}`);
	const prs = [];
	for (const node of graph.json.data.repository.pullRequests.nodes) {
		const pr = { number: node.number, draft: node.isDraft, autoMerge: Boolean(node.autoMergeRequest), sameRepo: node.headRepository?.nameWithOwner === repo, head: node.headRefOid, checks: node.commits.nodes[0]?.commit.statusCheckRollup?.state ?? null };
		if (pr.autoMerge && !pr.draft && pr.sameRepo) {
			const compare = await api(`/repos/${repo}/compare/master...${pr.head}`);
			if (compare.status !== 200) throw Error(`Comparing #${pr.number} returned ${compare.status}`);
			pr.behind = compare.json.behind_by > 0;
		}
		prs.push(pr);
	}
	const decision = chooseTrainAction(prs);
	console.log(decision.reason);
	if (decision.action !== "update") return summary(`🚂 ${decision.reason}`);
	for (const pr of decision.candidates) {
		const result = await api(`/repos/${repo}/pulls/${pr.number}/update-branch`, { method: "PUT", body: { expected_head_sha: pr.head } });
		if (result.status === 202) return summary(`🚂 Updated #${pr.number} with master. ${decision.reason}`);
		// A conflict needs its author; keep the train moving with the next candidate.
		console.log(`#${pr.number} could not be updated (${result.status}: ${result.json.message ?? "no message"}).`);
	}
	summary("🚂 No behind auto-merge pull request could be updated; each needs its conflicts resolved.");
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
