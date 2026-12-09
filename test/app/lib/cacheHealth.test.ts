/** @jest-environment node */
import type { QueryClient } from "@/db/client";

it("shares concurrent cache samples, expires them and never caches failures", async () => {
	const { getCacheHealthCounts } = await import("@lib/cacheHealth");
	let time = 1000;
	const clock = jest.spyOn(Date, "now").mockImplementation(() => time);
	const expected = [
		{ type: "clip", count: 2, unavailable: 1, staleValidated: 3 },
		{ type: "avatar", count: 4, unavailable: 0, staleValidated: 0 },
	];
	let release!: () => void;
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	let failing = false;
	// Each sample reads per-type totals (grouped), then the unavailable and stale clip counts (filtered).
	const filtered = [[{ count: 1 }], [{ count: 3 }]];
	const select = jest.fn(() => {
		let rows: unknown[] = filtered[(select.mock.calls.length - 2) % 3] ?? [];
		const chain = {
			from: () => chain,
			groupBy: () => {
				rows = [
					{ type: "clip", count: 2 },
					{ type: "avatar", count: 4 },
				];
				return chain;
			},
			where: () => chain,
			execute: async () => {
				await gate;
				if (failing) throw new Error("timeout");
				return rows;
			},
		};
		return chain;
	});
	const db = { select } as unknown as QueryClient;
	try {
		const first = getCacheHealthCounts(db, new Date());
		const second = getCacheHealthCounts(db, new Date());
		release();
		expect(await first).toEqual(expected);
		expect(await second).toEqual(expected);
		expect(select).toHaveBeenCalledTimes(3);
		await getCacheHealthCounts(db, new Date());
		expect(select).toHaveBeenCalledTimes(3);
		time += 30001;
		failing = true;
		await expect(getCacheHealthCounts(db, new Date())).rejects.toThrow("timeout");
		failing = false;
		expect(await getCacheHealthCounts(db, new Date())).toEqual(expected);
		expect(select).toHaveBeenCalledTimes(9);
	} finally {
		clock.mockRestore();
	}
});
