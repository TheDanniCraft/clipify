import { test } from "node:test";
import assert from "node:assert/strict";
import { chooseTrainAction } from "./merge-train.mjs";

const pr = (number, change = {}) => ({ number, draft: false, autoMerge: true, sameRepo: true, behind: true, checks: "SUCCESS", ...change });

test("the oldest behind auto-merge pull request is updated first", () => {
	const decision = chooseTrainAction([pr(1, { autoMerge: false }), pr(2, { draft: true }), pr(3, { sameRepo: false }), pr(4), pr(5)]);
	assert.equal(decision.action, "update");
	assert.deepEqual(
		decision.candidates.map((c) => c.number),
		[4, 5],
	);
});

test("a pull request already updated and validating holds the train", () => {
	for (const checks of ["PENDING", "EXPECTED"]) {
		const decision = chooseTrainAction([pr(4), pr(5, { behind: false, checks })]);
		assert.equal(decision.action, "wait");
		assert.equal(decision.pr.number, 5);
	}
});

test("an up-to-date pull request whose checks failed does not stall the train", () => {
	const decision = chooseTrainAction([pr(4, { behind: false, checks: "FAILURE" }), pr(5)]);
	assert.equal(decision.action, "update");
	assert.equal(decision.candidates[0].number, 5);
});

test("nothing happens without behind auto-merge pull requests", () => {
	assert.equal(chooseTrainAction([pr(4, { behind: false }), pr(5, { autoMerge: false })]).action, "none");
});
