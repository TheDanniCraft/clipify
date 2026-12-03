#!/usr/bin/env node
// Merge train: keeps at most one auto-merge pull request updated with master and validating at a
// time, so complete CI runs for one candidate instead of every behind PR at once.
// Order: an up-to-date green PR (it needs no new run), then Gitmoji type (fixes and security,
// features, the rest, dependency updates last), then the oldest. Renovate branches are never
// updated by the train: Renovate is asked to rebase so it regenerates its own lockfile.
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const QUERY = `query($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    pullRequests(states: OPEN, baseRefName: "master", first: 100, orderBy: { field: CREATED_AT, direction: ASC }) {
      nodes { number title body createdAt updatedAt isDraft mergeable headRefName headRefOid
        author { login } autoMergeRequest { enabledAt } headRepository { nameWithOwner }
        commits(last: 1) { nodes { commit { statusCheckRollup { state } } } } }
    }
  }
}`;
export const REBASE_UNCHECKED = "- [ ] <!-- rebase-check -->";
export const REBASE_CHECKED = "- [x] <!-- rebase-check -->";
// A ticked rebase box holds the train while Renovate works on it, but never indefinitely.
export const REBASE_WAIT_MINUTES = 60;
const PENDING = ["PENDING", "EXPECTED"];

export function gitmojiRank(title) {
	if (/^(🐛|🚑|🔒)/u.test(title)) return 0;
	if (/^✨/u.test(title)) return 1;
	if (/^⬆/u.test(title)) return 3;
	return 2;
}

// prs: open master PRs with { number, title, createdAt, updatedAt, draft, autoMerge, sameRepo,
// conflicting, renovate, rebaseRequested, behind, checks }; checks is the head commit's rollup state.
export function chooseTrainAction(prs, now = new Date()) {
	const queued = prs.filter((pr) => pr.autoMerge && !pr.draft && pr.sameRepo && !pr.conflicting);
	const inFlight = queued.find((pr) => (!pr.behind && PENDING.includes(pr.checks)) || (pr.behind && pr.renovate && pr.rebaseRequested && now - Date.parse(pr.updatedAt) < REBASE_WAIT_MINUTES * 60_000));
	if (inFlight) return { action: "wait", pr: inFlight, reason: inFlight.behind ? `Renovate is rebasing #${inFlight.number}.` : `#${inFlight.number} is up to date and still validating.` };
	const ready = (pr) => !pr.behind && pr.checks === "SUCCESS";
	const order = queued.filter((pr) => ready(pr) || pr.behind).toSorted((a, b) => Number(!ready(a)) - Number(!ready(b)) || gitmojiRank(a.title) - gitmojiRank(b.title) || Date.parse(a.createdAt) - Date.parse(b.createdAt));
	if (!order.length) return { action: "none", reason: "No auto-merge pull request is behind master." };
	if (ready(order[0])) return { action: "wait", pr: order[0], reason: `#${order[0].number} is up to date and green; auto-merge lands it without a new run.` };
	return { action: "advance", queue: order.filter((pr) => pr.behind).map((pr) => ({ pr, method: pr.renovate ? "rebase" : "update" })), reason: `#${order[0].number} is next behind master.` };
}

function github(token) {
	const headers = { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
	return async (path, { method = "GET", body } = {}) => {
		const response = await fetch(`https://api.github.com${path}`, { method, headers, body: body && JSON.stringify(body) });
		const json = await response.json().catch(() => ({}));
		return { status: response.status, json };
	};
}

async function advance(api, repo, { pr, method }) {
	if (method === "rebase") {
		if (!pr.body.includes(REBASE_UNCHECKED) && !pr.body.includes(REBASE_CHECKED)) return `#${pr.number} has no Renovate rebase checkbox.`;
		const unchecked = pr.body.replace(REBASE_CHECKED, REBASE_UNCHECKED);
		// An ignored earlier request is still ticked; clear it first so the new tick is an edit Renovate sees.
		if (unchecked !== pr.body) await api(`/repos/${repo}/pulls/${pr.number}`, { method: "PATCH", body: { body: unchecked } });
		const result = await api(`/repos/${repo}/pulls/${pr.number}`, { method: "PATCH", body: { body: unchecked.replace(REBASE_UNCHECKED, REBASE_CHECKED) } });
		return result.status === 200 ? null : `#${pr.number} rebase request returned ${result.status}.`;
	}
	const result = await api(`/repos/${repo}/pulls/${pr.number}/update-branch`, { method: "PUT", body: { expected_head_sha: pr.head } });
	return result.status === 202 ? null : `#${pr.number} could not be updated (${result.status}: ${result.json.message ?? "no message"}).`;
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
		const pr = {
			number: node.number,
			title: node.title,
			body: node.body ?? "",
			createdAt: node.createdAt,
			updatedAt: node.updatedAt,
			draft: node.isDraft,
			autoMerge: Boolean(node.autoMergeRequest),
			sameRepo: node.headRepository?.nameWithOwner === repo,
			conflicting: node.mergeable === "CONFLICTING",
			renovate: node.author?.login === "renovate" || node.headRefName.startsWith("renovate/"),
			rebaseRequested: (node.body ?? "").includes(REBASE_CHECKED),
			head: node.headRefOid,
			checks: node.commits.nodes[0]?.commit.statusCheckRollup?.state ?? null,
		};
		if (pr.autoMerge && !pr.draft && pr.sameRepo && !pr.conflicting) {
			const compare = await api(`/repos/${repo}/compare/master...${pr.head}`);
			if (compare.status !== 200) throw Error(`Comparing #${pr.number} returned ${compare.status}`);
			pr.behind = compare.json.behind_by > 0;
		}
		prs.push(pr);
	}
	const decision = chooseTrainAction(prs);
	console.log(decision.reason);
	if (decision.action !== "advance") return summary(`🚂 ${decision.reason}`);
	for (const step of decision.queue) {
		const failure = await advance(api, repo, step);
		if (!failure) return summary(`🚂 ${step.method === "rebase" ? "Asked Renovate to rebase" : "Updated"} #${step.pr.number} with master. ${decision.reason}`);
		// A failed update needs its author; keep the train moving with the next candidate.
		console.log(failure);
	}
	summary("🚂 No behind auto-merge pull request could be advanced; each needs its author.");
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
