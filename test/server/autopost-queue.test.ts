/** @jest-environment node */
import { runMcpProbe } from "../support/mcp/probe";

const probe = (mode: string) => runMcpProbe("autopost-queue-probe", [mode], 60000);

test.each([["interrupted"], ["reconnected"]])(
	"waits for the real end of an %s stream and posts it once",
	(mode) => {
		expect(probe(mode)).toEqual({
			whileLive: { runs: [{ started: 0, ended: 60, status: "pending", attempts: 0, candidates: 0 }], posts: [] },
			runs: [{ started: 0, ended: 180, status: "done", attempts: 1, candidates: 2 }],
			posts: [
				{ clip: "late", status: "queued", pinged: true },
				{ clip: "early", status: "queued", pinged: false },
			],
		});
	},
	65000,
);

test("keeps two streams of one day apart", () => {
	expect(probe("separate-streams")).toEqual([
		{ started: 0, ended: 60 },
		{ started: 180, ended: 240 },
	]);
}, 65000);

test("an unknown live status delays posts but does not hold them back forever", () => {
	expect(probe("unknown-status")).toEqual({ waiting: "pending", later: "done", posts: [{ clip: "only", status: "queued", pinged: true }] });
}, 65000);

test("a post whose outcome cannot be stored does not stop the rest of the batch", () => {
	expect(probe("outcome-lost")).toEqual({
		published: ["A", "B", "C"],
		posts: [
			{ clip: "A", status: "claimed" },
			{ clip: "B", status: "posted" },
			{ clip: "C", status: "posted" },
		],
	});
}, 65000);

test("skips a post that another worker has taken over", () => {
	expect(probe("claim-lost")).toEqual({
		published: ["A"],
		posts: [
			{ clip: "A", status: "posted" },
			{ clip: "B", status: "claimed" },
		],
	});
}, 65000);

test("holds posts back while a place is paused and gives up on old ones", () => {
	expect(probe("paused")).toEqual({
		paused: {
			published: [],
			posts: [
				{ clip: "A", status: "queued" },
				{ clip: "B", status: "dismissed" },
			],
		},
		published: ["A"],
	});
}, 65000);

test("never sends a video again by itself when the platform may already have it", () => {
	expect(probe("interrupted-send")).toEqual({
		published: ["B"],
		posts: [
			{ clip: "A", status: "failed" },
			{ clip: "B", status: "posted" },
		],
	});
}, 65000);

test("reports the queue, results and render load for the health endpoint", () => {
	const place = { places: 0, automaticPlaces: 0, waiting: 0, awaitingApproval: 0, posted24h: 0, failed24h: 0, postedTotal: 0 };
	const none = { waiting: 0, scheduled: 0, paused: 0, working: 0, stalled: 0, processing: 0, awaitingApproval: 0, oldestWaitSeconds: 0 };
	const { empty, health, paused } = probe("health");
	expect(empty).toEqual({ queue: none, posts: { posted24h: 0, failed24h: 0, postedTotal: 0, averageDelaySeconds: 0 } });
	expect(health).toMatchObject({
		automations: { total: 1, enabled: 1 },
		queue: { waiting: 1, scheduled: 1, paused: 0, working: 1, stalled: 1, processing: 0, awaitingApproval: 1, oldestWaitSeconds: 10 },
		posts: { posted24h: 1, failed24h: 1, postedTotal: 2, averageDelaySeconds: 60 },
		workers: { connected: 0, capacity: 0, active: 0, succeeded: 0, failed: 0 },
		renders: { started: 2, succeeded: 1, failed: 1, active: 0 },
		byProvider: { discord: { places: 1, waiting: 1, awaitingApproval: 1, posted24h: 1, failed24h: 1, postedTotal: 2 }, youtube: place, tiktok: place, instagram: place },
		failureReasons24h: { clip_unavailable: 1 },
	});
	// Posts of a switched-off place are paused, not waiting.
	expect(paused).toMatchObject({ waiting: 0, scheduled: 0, paused: 2, oldestWaitSeconds: 0 });
}, 65000);

test("gives Pro posts a head start without holding Free posts back forever", () => {
	expect(probe("priority")).toEqual(["FREE-OLD", "PRO", "FREE"]);
}, 65000);

test("tells the renderer when many posts are waiting", () => {
	expect(probe("busy")).toEqual({ first: true, last: false, published: 153 });
}, 65000);

test("does nothing for a suspended account", () => {
	expect(probe("suspended")).toEqual({ queued: 0, published: [] });
}, 65000);

test("a late post pings nobody", () => {
	expect(probe("late")).toEqual({ A: null, B: "555555555555555555" });
}, 65000);

test("stores an ended stream with the live state and survives a failing queue", () => {
	expect(probe("live-poll")).toEqual({ stored: 1, endedAfterFailure: ["queue"], saved: ["queue"] });
}, 65000);
