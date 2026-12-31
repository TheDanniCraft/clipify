import "server-only";
import { observeTwitchRefresh } from "./notifications/twitch-account-access";
import { withoutDatabaseRequest } from "@/db/request-scope";

import { db, dbPool } from "@/db/client";
import { account as authAccountTable } from "@/db/auth-schema";
import { creatorIdentityLinksTable, usersTable } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import type { Pool } from "pg";

type CredentialWaiter = { start: () => void; timer: ReturnType<typeof setTimeout> };
const credentialCapacity = new WeakMap<Pool, { active: number; waiters: Set<CredentialWaiter> }>();

/** Reserve storage connections while session advisory locks coordinate provider rotation. */
function takeCredentialCapacity(pool: Pool): Promise<() => void> {
	const maximum = pool.options.max ?? 10;
	if (!Number.isSafeInteger(maximum) || maximum < 2) return Promise.reject(new Error("PROVIDER_CREDENTIAL_CAPACITY_UNAVAILABLE"));
	const limit = Math.min(2, maximum - 1);
	let capacity = credentialCapacity.get(pool);
	if (!capacity) {
		capacity = { active: 0, waiters: new Set() };
		credentialCapacity.set(pool, capacity);
	}
	const state = capacity;
	return new Promise((resolve, reject) => {
		let released = false;
		const release = () => {
			if (released) return;
			released = true;
			state.active--;
			const next = state.waiters.values().next().value;
			if (next) {
				state.waiters.delete(next);
				clearTimeout(next.timer);
				next.start();
			}
		};
		const start = () => {
			state.active++;
			resolve(release);
		};
		if (state.active < limit) {
			start();
			return;
		}
		const waiter: CredentialWaiter = {
			start,
			timer: setTimeout(() => {
				state.waiters.delete(waiter);
				reject(new Error("PROVIDER_CREDENTIAL_CAPACITY_UNAVAILABLE"));
			}, 10000),
		};
		state.waiters.add(waiter);
	});
}

export async function withSerializedProviderCredential<T>(pool: Pool, accountId: string, operation: () => Promise<T>): Promise<T> {
	return withoutDatabaseRequest(async () => {
		const releaseCapacity = await takeCredentialCapacity(pool);
		try {
			const client = await pool.connect();
			try {
				await client.query("SELECT pg_advisory_lock(hashtextextended($1, 0))", [`clipify:twitch:${accountId}`]);
				return await operation();
			} finally {
				let discard = false;
				await client.query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", [`clipify:twitch:${accountId}`]).catch(() => {
					discard = true;
				});
				client.release(discard);
			}
		} finally {
			releaseCapacity();
		}
	});
}

export async function getBetterAuthProviderAccessToken(creatorId: string, signInAuthUserId?: string) {
	// During first sign-in Better Auth exists before Clipify's identity link does.
	const links = signInAuthUserId ? [] : await db.select({ authUserId: creatorIdentityLinksTable.authUserId }).from(creatorIdentityLinksTable).where(eq(creatorIdentityLinksTable.creatorId, creatorId)).limit(1).execute();
	const authUserId = signInAuthUserId ?? links[0]?.authUserId;
	if (!authUserId) return null;
	const accounts = await db
		.select({ id: authAccountTable.id })
		.from(authAccountTable)
		.where(and(eq(authAccountTable.userId, authUserId), eq(authAccountTable.providerId, "twitch"), signInAuthUserId ? eq(authAccountTable.accountId, creatorId) : undefined))
		.limit(1)
		.execute();
	const accountId = accounts[0]?.id;
	if (!accountId) return null;

	return withSerializedProviderCredential(dbPool, accountId, async () => {
		const { auth } = await import("@/auth/config");
		return observeTwitchRefresh(creatorId, () => auth.api.getAccessToken({ body: { accountId, userId: authUserId } }));
	});
}

/** Only a clear refusal counts. An outage or timeout says nothing about the token. */
async function twitchRefusesToken(accessToken: string) {
	try {
		const response = await fetch("https://id.twitch.tv/oauth2/validate", { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(10_000) });
		return response.status === 401;
	} catch {
		return false;
	}
}

/** True only when Twitch itself refused the saved grant. An outage or timeout keeps it. */
export async function twitchGrantWasRejected(creatorId: string, authUserId: string) {
	try {
		const token = await getBetterAuthProviderAccessToken(creatorId, authUserId);
		if (!token?.accessToken || !(await twitchRefusesToken(token.accessToken))) return false;
		// Twitch can end a token hours before its saved expiry. Marking it expired makes the next read renew it.
		await db
			.update(authAccountTable)
			.set({ accessTokenExpiresAt: new Date(0) })
			.where(and(eq(authAccountTable.userId, authUserId), eq(authAccountTable.providerId, "twitch"), eq(authAccountTable.accountId, creatorId)));
		await getBetterAuthProviderAccessToken(creatorId, authUserId);
		return false;
	} catch {
		// A refused refresh disconnects the creator automatically; signing in connects them again.
		const [creator] = await db.select({ disabled: usersTable.disabled, disableType: usersTable.disableType }).from(usersTable).where(eq(usersTable.id, creatorId)).limit(1);
		return creator?.disabled === true && creator.disableType === "automatic";
	}
}
