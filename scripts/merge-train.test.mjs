import { test } from "node:test";
import assert from "node:assert/strict";
import { chooseTrainAction, gitmojiRank } from "./merge-train.mjs";

const now = new Date("2026-12-03T12:00:00Z");
let day = 1;
const pr = (number, change = {}) => ({
	number,
	title: "♻️ Refactor",
	createdAt: `2026-11-${String(day++).padStart(2, "0")}T00:00:00Z`,
	updatedAt: "2026-12-03T00:00:00Z",
	draft: false,
	autoMerge: true,
	sameRepo: true,
	conflicting: false,
	renovate: false,
	rebaseRequested: false,
	behind: true,
	checks: "SUCCESS",
	...change,
});
const queue = (decision) => decision.queue.map((step) => [step.pr.number, step.method]);

test("Gitmoji types rank fixes and security, features, the rest, then dependency updates", () => {
	assert.deepEqual(["🐛 Fix", "🚑️ Hotfix", "🔒️ Secure", "✨ Add", "♻️ Refactor", "⬆️ Bump"].map(gitmojiRank), [0, 0, 0, 1, 2, 3]);
});

test("behind candidates follow Gitmoji type, then age, skipping drafts, forks, conflicts and PRs without auto-merge", () => {
	const decision = chooseTrainAction([pr(1, { title: "⬆️ Bump next" }), pr(2), pr(3, { title: "✨ Add" }), pr(4, { title: "🐛 Fix", draft: true }), pr(5, { title: "🐛 Fix", conflicting: true }), pr(6, { title: "🐛 Fix", sameRepo: false }), pr(7, { title: "🐛 Fix", autoMerge: false }), pr(8, { title: "🔒️ Patch" }), pr(9, { title: "✨ Add" })], now);
	assert.equal(decision.action, "advance");
	assert.deepEqual(queue(decision), [
		[8, "update"],
		[3, "update"],
		[9, "update"],
		[2, "update"],
		[1, "update"],
	]);
});

test("an up-to-date green pull request goes first and needs no new run", () => {
	const decision = chooseTrainAction([pr(1, { title: "🐛 Fix" }), pr(2, { title: "⬆️ Bump", behind: false })], now);
	assert.equal(decision.action, "wait");
	assert.equal(decision.pr.number, 2);
});

test("Renovate pull requests are asked to rebase, never updated by the train", () => {
	assert.deepEqual(queue(chooseTrainAction([pr(1, { title: "⬆️ Bump next", renovate: true })], now)), [[1, "rebase"]]);
});

test("a validating candidate or a recent Renovate rebase request holds the train", () => {
	for (const held of [pr(2, { behind: false, checks: "PENDING" }), pr(2, { behind: false, checks: "EXPECTED" }), pr(2, { renovate: true, rebaseRequested: true, updatedAt: "2026-12-03T11:30:00Z" })]) {
		const decision = chooseTrainAction([pr(1, { title: "🐛 Fix" }), held], now);
		assert.equal(decision.action, "wait");
		assert.equal(decision.pr.number, 2);
	}
});

test("failed checks and an ignored rebase request do not stall the train", () => {
	const decision = chooseTrainAction([pr(1, { behind: false, checks: "FAILURE" }), pr(2, { renovate: true, rebaseRequested: true, updatedAt: "2026-12-03T09:00:00Z" }), pr(3)], now);
	assert.equal(decision.action, "advance");
	assert.deepEqual(queue(decision), [
		[2, "rebase"],
		[3, "update"],
	]);
});

test("nothing happens without behind auto-merge pull requests", () => {
	assert.equal(chooseTrainAction([pr(4, { behind: false, checks: "FAILURE" }), pr(5, { autoMerge: false })], now).action, "none");
});
