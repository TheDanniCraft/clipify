import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { autopostProviderConfiguration } from "@/auth/autopost-providers";
import { previewName } from "./discord-preview";
import { captureUnexpectedError } from "@lib/sentryServer";
import { renderWorkerCapacity } from "@/server/render-worker/broker";
import { processAutopostPosts, processAutopostRuns } from "./runs";

declare global {
	var __autopostSchedulerStarted: boolean | undefined;
	var __autopostSchedulerRunning: boolean | undefined;
	var __discordFollowsRunning: boolean | undefined;
	var __discordApprovalsRunning: boolean | undefined;
	var __autopostSchedulerTimer: ReturnType<typeof setInterval> | undefined;
}

/** This server works on one batch at a time. A render worker has room for more, so then each of its places gets its own post. */
export async function publishDuePosts() {
	const lanes = Math.min(renderWorkerCapacity(), 32);
	if (lanes < 2) return void (await processAutopostPosts());
	const results = await Promise.allSettled(
		Array.from({ length: lanes }, async () => {
			for (let count = 0; count < 25 && (await processAutopostPosts({ batchSize: 1 })); count++);
		}),
	);
	const failed = results.find((result) => result.status === "rejected");
	if (failed) throw failed.reason;
}

/** Builds posts for ended streams and publishes them. */
export function startAutopostScheduler() {
	if (process.env.DISABLE_BACKGROUND_JOBS === "true" || process.env.NODE_ENV === "test" || process.env.NEXT_PHASE === "phase-production-build" || globalThis.__autopostSchedulerStarted) return;
	const run = async () => {
		if (globalThis.__autopostSchedulerRunning) return;
		globalThis.__autopostSchedulerRunning = true;
		try {
			const schema = await db.execute<{ present: boolean }>(sql`SELECT to_regclass('public.autopost_posts') IS NOT NULL AS present`);
			if (!schema.rows[0]?.present) return;
			await processAutopostRuns();
			await publishDuePosts();
		} catch (error) {
			captureUnexpectedError(error, "autopost-scheduler", "process-runs-and-posts");
		} finally {
			globalThis.__autopostSchedulerRunning = false;
		}
	};
	// Separate from the videos, which can take minutes: a live message has to go out right away.
	const runFollows = async () => {
		if (globalThis.__discordFollowsRunning) return;
		globalThis.__discordFollowsRunning = true;
		try {
			const schema = await db.execute<{ present: boolean }>(sql`SELECT to_regclass('public.discord_follows') IS NOT NULL AS present`);
			if (!schema.rows[0]?.present) return;
			await (await import("./discord-follows")).deliverDiscordFollows();
		} catch (error) {
			captureUnexpectedError(error, "autopost-scheduler", "post-followed-streamers");
		} finally {
			globalThis.__discordFollowsRunning = false;
		}
	};
	const runApprovals = async () => {
		if (globalThis.__discordApprovalsRunning) return;
		globalThis.__discordApprovalsRunning = true;
		try {
			const schema = await db.execute<{ present: boolean }>(sql`SELECT to_regclass('public.discord_approval_notices') IS NOT NULL AS present`);
			if (!schema.rows[0]?.present || !autopostProviderConfiguration("discord")) return;
			await (await import("./discord-approvals")).announceWaitingPosts();
		} catch (error) {
			captureUnexpectedError(error, "autopost-scheduler", "announce-waiting-posts");
		} finally {
			globalThis.__discordApprovalsRunning = false;
		}
	};
	globalThis.__autopostSchedulerStarted = true;
	// Production and the test environments each have their own Discord app, so every server serves the commands of its own bot.
	const syncCommands = () => void import("./discord").then(({ syncDiscordCommands }) => syncDiscordCommands()).catch((error) => captureUnexpectedError(error, "autopost-scheduler", "sync-discord-commands"));
	syncCommands();
	const tick = () => {
		void run();
		void runFollows();
		void runApprovals();
		void import("./discord-gateway").then(({ connectDiscordBot }) => connectDiscordBot()).catch((error) => captureUnexpectedError(error, "autopost-scheduler", "connect-discord-bot"));
	};
	tick();
	globalThis.__autopostSchedulerTimer = setInterval(() => {
		tick();
		// A preview stays quiet until it knows which one was chosen.
		if (previewName() && !globalThis.__discordPreview) syncCommands();
	}, 30_000);
	globalThis.__autopostSchedulerTimer.unref?.();
}
