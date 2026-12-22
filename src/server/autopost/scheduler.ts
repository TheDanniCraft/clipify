import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { captureUnexpectedError } from "@lib/sentryServer";
import { processAutopostPosts, processAutopostRuns } from "./runs";

declare global {
	var __autopostSchedulerStarted: boolean | undefined;
	var __autopostSchedulerRunning: boolean | undefined;
	var __autopostSchedulerTimer: ReturnType<typeof setInterval> | undefined;
}

/** Builds posts for ended streams and publishes them; one batch at a time per process. */
export function startAutopostScheduler() {
	if (process.env.DISABLE_BACKGROUND_JOBS === "true" || process.env.NODE_ENV === "test" || process.env.NEXT_PHASE === "phase-production-build" || globalThis.__autopostSchedulerStarted) return;
	const run = async () => {
		if (globalThis.__autopostSchedulerRunning) return;
		globalThis.__autopostSchedulerRunning = true;
		try {
			const schema = await db.execute<{ present: boolean }>(sql`SELECT to_regclass('public.autopost_posts') IS NOT NULL AS present`);
			if (!schema.rows[0]?.present) return;
			await processAutopostRuns();
			await processAutopostPosts();
		} catch (error) {
			captureUnexpectedError(error, "autopost-scheduler", "process-runs-and-posts");
		} finally {
			globalThis.__autopostSchedulerRunning = false;
		}
	};
	globalThis.__autopostSchedulerStarted = true;
	// Production and the test environments each have their own Discord app, so every server serves the commands of its own bot.
	void import("./discord").then(({ syncDiscordCommands }) => syncDiscordCommands()).catch((error) => captureUnexpectedError(error, "autopost-scheduler", "sync-discord-commands"));
	const tick = () => {
		void run();
		void import("./discord-gateway").then(({ connectDiscordBot }) => connectDiscordBot()).catch((error) => captureUnexpectedError(error, "autopost-scheduler", "connect-discord-bot"));
	};
	tick();
	globalThis.__autopostSchedulerTimer = setInterval(tick, 30_000);
	globalThis.__autopostSchedulerTimer.unref?.();
}
