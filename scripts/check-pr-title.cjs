/* eslint-disable @typescript-eslint/no-require-imports */
const gitmojis = require("./gitmojis.json");

function validatePullRequestTitle(title) {
	const emoji = typeof title === "string" && gitmojis.find((value) => title.startsWith(`${value} `));
	const message = emoji && title.slice(emoji.length + 1);
	if (!emoji || title.trim() !== title || /[\r\n]/.test(title) || [...title].length >= 60 || !/^[A-Z][a-z]+\s/.test(message) || /\p{Extended_Pictographic}/u.test(message)) {
		throw new Error("PR title must use one Gitmoji, a capitalized action verb, and fewer than 60 characters (for example: 🐛 Fix OAuth refresh).");
	}
}

// A merge queue group carries the prepared squash commit instead of a pull request.
// Its subject is the PR title plus GitHub's " (#123)" suffix, so validate the title part.
function titleFromEvent(event) {
	if (event.pull_request) return event.pull_request.title;
	const subject = event.merge_group?.head_commit?.message?.split("\n")[0];
	return typeof subject === "string" ? subject.replace(/ \(#\d+\)$/, "") : undefined;
}

module.exports = { validatePullRequestTitle, titleFromEvent };
if (require.main === module) {
	const event = JSON.parse(require("node:fs").readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
	validatePullRequestTitle(titleFromEvent(event));
	console.log("PR title is suitable for the squash commit.");
}
