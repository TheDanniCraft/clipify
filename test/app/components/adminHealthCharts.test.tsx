import React from "react";
import { act, render, screen } from "@testing-library/react";
import AdminHealthCharts from "@/app/components/adminHealthCharts";
import sample from "../../../grafana/mcp-health-sample.json";
import type { InstanceHealthSnapshot } from "@/app/lib/instanceHealth";

jest.mock("@heroui/react", () => ({
	Card: Object.assign(({ children }: { children: React.ReactNode }) => <section>{children}</section>, {
		Header: ({ children }: { children: React.ReactNode }) => <header>{children}</header>,
		Content: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
	}),
}));

jest.mock("recharts", () => ({
	ResponsiveContainer: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
	BarChart: ({ children, width }: { children: React.ReactNode; width?: number }) => (
		<div data-testid='bar-chart' data-width={String(width ?? "")}>
			{children}
		</div>
	),
	Bar: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
	Cell: () => null,
	CartesianGrid: () => null,
	XAxis: () => null,
	YAxis: () => null,
	Tooltip: () => null,
	PieChart: ({ children, width }: { children: React.ReactNode; width?: number }) => (
		<div data-testid='pie-chart' data-width={String(width ?? "")}>
			{children}
		</div>
	),
	Pie: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
	RadialBarChart: ({ children, width }: { children: React.ReactNode; width?: number }) => (
		<div data-testid='radial-chart' data-width={String(width ?? "")}>
			{children}
		</div>
	),
	PolarAngleAxis: () => null,
	RadialBar: () => null,
}));

const healthSnapshot: InstanceHealthSnapshot = {
	autopost: sample.autopost as unknown as InstanceHealthSnapshot["autopost"],
	gifts: sample.gifts,
	presence: sample.presence,
	conversion: {
		webhooks: { failed: 0, staleProcessing: 0, oldestProcessingAgeSeconds: 0 },
		signups30d: 0,
		activated30d: 0,
		checkoutCreators30d: 0,
		paidCreators30d: 0,
		mature7dCreators: 0,
		connectedAppSignups30d: 0,
		connectedAppMature7dCreators: 0,
		connectedAppActivatedWithin7d: 0,
		activatedWithin7d: 0,
		operations: { authSessionCreated: 0, checkoutRequested: 0, checkoutCreated: 0, checkoutUnavailable: 0, checkoutAlreadyOwned: 0, webhookReceived: 0, webhookFailed: 0, webhookProcessed: 0, analyticsConsentExcluded: 0 },
	},
	onboarding: { startedAccounts: 0, inProgressAccounts: 0, overlayLinkCopiedAccounts: 0, tasks: {}, trackedAccounts: 0, untrackedAccounts: 0, invalidProgressAccounts: 0, tasksPerAccount: 18, accountsWithProgress: 0, completedAccounts: 0, completedTasks: 0, skippedTasks: 0, completionRate: 0, averageProgress: 0, sections: {} },
	crawler: { ...sample.crawler, oldestOverdueRecentSeconds: 0, oldestOverdueBackfillSeconds: 0 },
	notifications: sample.notifications,
	mcp: sample.mcp,
	mcpClients: null,
	status: "ok",
	time: "2026-03-09T00:00:00.000Z",
	uptimeSec: 1200,
	app: { env: "test", version: "abc123" },
	counts: {
		users: 10,
		usersFree: 7,
		usersPaid: 3,
		activeUsers24h: 5,
		activeUsers7d: 8,
		activeUsers30d: 10,
		overlaysTotal: 20,
		overlaysActive: 15,
		overlaysPaused: 5,
		activeOverlayOwnersFree: 4,
		activeOverlayOwnersPaid: 3,
	},
	accounts: {
		disabledUsers: 1,
		disabledManual: 1,
		disabledAutomatic: 0,
		neverLoggedIn: 2,
		disabledReasonCounts: {
			abuse: 1,
		},
	},
	playlists: {
		total: 4,
		nonEmpty: 3,
		empty: 1,
		clipRows: 24,
		avgClipsPerPlaylist: 6,
		overlaysWithPlaylist: 7,
		activeOverlaysWithPlaylist: 5,
	},
	rewards: {
		overlaysWithReward: 3,
		activeOverlaysWithReward: 2,
		uniqueRewardIds: 3,
		ownersWithReward: 2,
	},
	overlayConfig: {
		byType: {
			last_month: 2,
			playlist: 1,
		},
		byPlaybackMode: {
			random: 2,
			top: 1,
		},
	},
	newsletter: {
		settingsRows: 10,
		optedIn: 8,
		optedOut: 2,
		consentSourceCounts: {
			soft_opt_in_default: 6,
			settings_page_explicit_optin: 2,
			settings_page_optout: 2,
		},
		optedOutSourceCounts: {
			settings_page_optout: 2,
		},
	},
	community: {
		totalUsers: 10,
		optedInUsers: 3,
		optedOutUsers: 7,
		optInRate: 0.3,
	},
	queues: {
		clipQueueDepth: 3,
		modQueueDepth: 1,
	},
	clips: {
		fallbackReasons: { missingCredentials: 0, disabledAccount: 0, refreshFailed: 0, missingScope: 0, apiRejected: 0, apiError: 0, rateLimited: 0, emptyResponse: 0 },
		fetches: {
			v1GraphQL: 50,
			v2TwitchApi: 200,
			v2FallbackGraphQL: 5,
			v2RateLimited: 2,
		},
	},
	twitchRateLimit: {
		history: [],
	},
	auth: {
		tokenRows: 10,
		expiredTokens: 0,
		expiringIn24h: 2,
		readyForTwitchApiUsers: 5,
	},
	entitlements: {
		activeGrantUsers: 1,
		activeGrantUsersOnFree: 1,
		activeGrantCount: 2,
		effectiveProUsersEstimate: 4,
		grantsBySource: { manual: 1 },
		grantsByEntitlement: { pro: 2 },
	},
	billing: {
		activeSubscriptions: 4,
		payingSubscriptions: 4,
		trialSubscriptions: 0,
		paymentProblemSubscriptions: 0,
		cancelingSubscriptions: 0,
	},
	runners: {
		total: 3,
		online: 2,
		offline: 1,
		owners: 2,
		streamSessionsTotal: 2,
		streamsDesiredRunning: 2,
		streamsActuallyRunning: 1,
		streamsErrored: 1,
		byOs: { linux: 2, windows: 1 },
		byVersion: { latest: 2, old: 1 },
		byMode: { "24/7": 1, failsafe: 1 },
		byDestination: { youtube: 1, twitch: 1, custom: 0 },
		byModeAndDestination: {
			"24/7": { youtube: 1, twitch: 0, custom: 0 },
			failsafe: { youtube: 0, twitch: 1, custom: 0 },
		},
	},
	cache: {
		entriesTotal: 1000,
		clipEntries: 900,
		avatarEntries: 50,
		gameEntries: 50,
		unavailableClips: 10,
		clipSyncStates: 12,
		clipSyncComplete: 9,
		backfillCompleteRatio: 0.75,
		staleValidatedClips: 3,
		globalReadHitRate: 0.824,
		globalReadTotal: 100,
		globalReadHits: 82,
		globalReadMisses: 18,
		globalStaleHits: 6,
		cacheReadMetricsStartedAt: "2026-03-08T00:00:00.000Z",
		lastCacheReadAt: "2026-03-09T00:00:00.000Z",
	},
	scheduler: {
		clipCache: {
			startedAt: "2026-03-08T00:00:00.000Z",
			intervalMs: 60000,
			batchSize: 25,
			lastRunAt: "2026-03-09T00:00:00.000Z",
			lastRunDurationMs: 150,
			lastRunOwnerCount: 12,
			totalRuns: 10,
			totalFailures: 0,
			lastError: null,
			dispatcher: null,
			classes: { recent: { samples: 0, lagP50Seconds: 0, lagP95Seconds: 0, twitch429: 0, rateLimitPauses: 0 }, backfill: { samples: 0, lagP50Seconds: 0, lagP95Seconds: 0, twitch429: 0, rateLimitPauses: 0 } },
		},
	},
	db: {
		ok: true,
		pingMs: 42,
		healthAggregationMs: 118,
	},
};

class MockResizeObserver {
	observe = jest.fn();
	disconnect = jest.fn();
	unobserve = jest.fn();
}

describe("components/adminHealthCharts", () => {
	let originalResizeObserver: typeof global.ResizeObserver;

	beforeEach(() => {
		originalResizeObserver = global.ResizeObserver;
		global.ResizeObserver = MockResizeObserver as unknown as typeof global.ResizeObserver;
		jest.clearAllMocks();
	});

	afterEach(() => {
		global.ResizeObserver = originalResizeObserver;
	});

	it("renders chart sections and key percentages", () => {
		render(<AdminHealthCharts health={healthSnapshot} />);

		expect(screen.getByText("Active Users Trend")).toBeInTheDocument();
		expect(screen.getByText("Overlay Distribution")).toBeInTheDocument();
		expect(screen.getByText("Health Gauges")).toBeInTheDocument();
		expect(screen.getByText("82.4%")).toBeInTheDocument();
		expect(screen.getByText("75.0%")).toBeInTheDocument();
	});

	it("measures width and renders chart nodes with numeric widths", async () => {
		const boxSpy = jest.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
			width: 600,
			height: 220,
			top: 0,
			left: 0,
			right: 600,
			bottom: 220,
			x: 0,
			y: 0,
			toJSON: () => ({}),
		} as DOMRect);
		const rafSpy = jest.spyOn(window, "requestAnimationFrame").mockImplementation((callback: FrameRequestCallback) => {
			callback(0);
			return 1;
		});

		render(<AdminHealthCharts health={healthSnapshot} />);
		expect(await screen.findAllByTestId("bar-chart")).not.toHaveLength(0);
		expect(screen.getAllByTestId("bar-chart")[0]).toHaveAttribute("data-width", "600");

		rafSpy.mockRestore();
		boxSpy.mockRestore();
	});

	it("handles missing ResizeObserver gracefully", () => {
		// @ts-expect-error - Testing missing global ResizeObserver
		delete global.ResizeObserver;
		const rafSpy = jest.spyOn(window, "requestAnimationFrame").mockImplementation((callback: FrameRequestCallback) => {
			callback(0);
			return 1;
		});

		render(<AdminHealthCharts health={healthSnapshot} />);
		rafSpy.mockRestore();
	});

	it("handles edge cases for scheduler data (zero runs, failures)", () => {
		const zeroHealth: InstanceHealthSnapshot = {
			...healthSnapshot,
			scheduler: {
				clipCache: {
					...healthSnapshot.scheduler.clipCache,
					totalRuns: 0,
					totalFailures: 0,
					lastRunDurationMs: null,
				},
			},
			counts: {
				...healthSnapshot.counts,
				users: 5,
				activeUsers30d: 10, // results in negative inactiveUsers which is handled by Math.max(0, ...)
			},
		};

		render(<AdminHealthCharts health={zeroHealth} />);
		expect(screen.getByText("Success: 0")).toBeInTheDocument();
		expect(screen.getByText("Failures: 0")).toBeInTheDocument();
	});

	it("handles ResizeObserver callback", () => {
		const observerCallbacks: Array<(entries: Array<{ contentRect: { width: number }; target: { getBoundingClientRect: () => { width: number } } }>) => void> = [];
		global.ResizeObserver = jest.fn().mockImplementation((cb) => {
			observerCallbacks.push(cb);
			return {
				observe: jest.fn(),
				disconnect: jest.fn(),
				unobserve: jest.fn(),
			};
		}) as unknown as typeof global.ResizeObserver;

		render(<AdminHealthCharts health={healthSnapshot} />);

		// Simulate resize for all observers
		act(() => {
			for (const cb of observerCallbacks) {
				cb([{ contentRect: { width: 800 }, target: { getBoundingClientRect: () => ({ width: 800 }) } }]);
			}
		});

		expect(screen.getAllByTestId("radial-chart")[0]).toHaveAttribute("data-width", "800");
	});
});
