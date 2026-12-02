/* eslint-disable @typescript-eslint/no-require-imports */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { validatePullRequestTitle, titleFromEvent } = require("./check-pr-title.cjs");
test("squash commit titles use one Gitmoji and a capitalized action", () => {
	for (const title of ["🐛 Fix OAuth refresh", "📈 Add onboarding statistics", "⚡️ Speed up CI feedback"]) assert.doesNotThrow(() => validatePullRequestTitle(title));
	for (const title of ["Fix OAuth refresh", ":bug: Fix OAuth refresh", "🐛 fix OAuth refresh", "🐛 fix: OAuth refresh", "🐛 Fix OAuth\nrefresh", "🐛 Fix OAuth ✨", "🚀 " + "A".repeat(60), " 🐛 Fix OAuth refresh", "🐛 Fix OAuth refresh "]) assert.throws(() => validatePullRequestTitle(title), /title|Gitmoji/);
});

test("merge queue groups validate the squash subject that will land on master", () => {
	assert.equal(titleFromEvent({ pull_request: { title: "🐛 Fix OAuth refresh" } }), "🐛 Fix OAuth refresh");
	const title = titleFromEvent({ merge_group: { head_commit: { message: "⚡️ Speed up CI feedback (#597)\n\nBody" } } });
	assert.equal(title, "⚡️ Speed up CI feedback");
	assert.doesNotThrow(() => validatePullRequestTitle(title));
	assert.throws(() => validatePullRequestTitle(titleFromEvent({ merge_group: { head_commit: { message: "fix stuff (#597)" } } })), /Gitmoji/);
	assert.throws(() => validatePullRequestTitle(titleFromEvent({})), /Gitmoji/);
});
