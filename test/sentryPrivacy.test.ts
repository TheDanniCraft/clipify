import { beforeSendError, beforeSendSpan, beforeSendTransaction } from "../sentry.privacy";

describe("Sentry privacy hooks", () => {
	it("drops expected recent-auth control flow", () => {
		expect(beforeSendError({ type: undefined, message: "RECENT_AUTH_REQUIRED" })).toBeNull();
		expect(beforeSendError({ type: undefined, exception: { values: [{ type: "Error", value: "RECENT_AUTH_REQUIRED" }] } })).toBeNull();
	});

	it("keeps other authorization failures", () => {
		expect(beforeSendError({ type: undefined, exception: { values: [{ type: "Error", value: "PERMISSION_DENIED" }] } })).not.toBeNull();
	});

	it("drops requests and keeps only scrubbed diagnostic context", () => {
		const event = beforeSendError({
			type: undefined,
			user: { email: "viewer@example.com" },
			request: { url: "https://clipify.us/?token=secret" },
			extra: { token: "secret" },
			breadcrumbs: [{ message: "private message" }],
			message: "Failed for viewer@example.com at https://clipify.us/?token=secret",
			exception: { values: [{ type: "Error", value: "viewer@example.com" }] },
		});
		if (!event) throw new Error("Expected diagnostic event");
		expect(event.user).toBeUndefined();
		expect(event.request).toBeUndefined();
		expect(event.extra).toEqual({ token: "[Filtered]" });
		expect(event.breadcrumbs).toMatchObject([{ message: "private message" }]);
		expect(event.message).not.toContain("viewer@example.com");
		expect(event.message).not.toContain("token=secret");
		expect(event.exception?.values?.[0].value).toBe("[email]");
	});

	it("keeps transaction names for route-level performance diagnosis", () => {
		const event = beforeSendTransaction({ type: "transaction", transaction: "/dashboard/overlay/private-id", transaction_info: { source: "url" } });
		expect(event.transaction).toBe("/dashboard/overlay/private-id");
	});

	it("keeps parameterized SQL diagnostics while filtering inline literals", () => {
		const span = beforeSendSpan({
			span_id: "0000000000000001",
			trace_id: "00000000000000000000000000000001",
			start_timestamp: 1,
			status: "ok",
			op: "db.query",
			description: "SELECT * FROM users WHERE email = 'viewer@example.com'",
			data: { "db.operation": "SELECT", "db.statement": "SELECT private_data", "db.collection.name": "users" },
		});
		expect(span.description).toBe("SELECT * FROM users WHERE email = '[Filtered]'");
		expect(span.data).toEqual({
			"db.operation": "SELECT",
			"db.statement": "SELECT private_data",
			"db.collection.name": "users",
		});
	});
});

test("drops only the deliberate refresh-required exception, preserving unrelated action failures", () => {
	const expected = { type: "UnrecognizedActionError", value: "Clipify has been updated. Refresh Clipify to continue." };
	expect(beforeSendError({ type: undefined, exception: { values: [expected] } })).toBeNull();
	expect(beforeSendError({ type: undefined, exception: { values: [{ type: "UnrecognizedActionError", value: 'Server Action "unknown" was not found on the server.' }] } })).not.toBeNull();
	expect(beforeSendError({ type: undefined, exception: { values: [{ ...expected, type: "Error" }] } })).not.toBeNull();
	expect(beforeSendError({ type: undefined, exception: { values: [expected, { type: "Error", value: "Database unavailable" }] } })).not.toBeNull();
});

describe("database availability errors during a switchover", () => {
	test.each([
		"terminating connection due to administrator command",
		"the database system is shutting down",
		"the database system is starting up",
		"the database system is not yet accepting connections",
		"the database system is in recovery mode",
		"cannot execute UPDATE in a read-only transaction",
		"Connection terminated unexpectedly",
		"Connection terminated due to connection timeout",
		"timeout exceeded when trying to connect",
		"Client has encountered a connection error and is not queryable",
		"connect ECONNREFUSED 127.0.0.1:5432",
		"read ECONNRESET 10.0.0.2:5432",
	])("%s groups into one database-unavailable issue", (value) => {
		const event = beforeSendError({ type: undefined, exception: { values: [{ type: "Error", value }] } });
		expect(event?.fingerprint).toEqual(["database-unavailable"]);
		expect(event?.tags).toMatchObject({ "database.availability": "unavailable" });
	});

	test("a wrapped cause is recognized as well", () => {
		const event = beforeSendError({
			type: undefined,
			exception: {
				values: [
					{ type: "Error", value: "Connection terminated unexpectedly" },
					{ type: "DrizzleQueryError", value: "Failed query: select 1" },
				],
			},
		});
		expect(event?.fingerprint).toEqual(["database-unavailable"]);
	});

	test.each(["connect ECONNREFUSED 104.16.0.1:443", "duplicate key value violates unique constraint", 'relation "users" does not exist', "read ECONNRESET"])("%s keeps its own grouping", (value) => {
		const event = beforeSendError({ type: undefined, exception: { values: [{ type: "Error", value }] } });
		expect(event?.fingerprint).toBeUndefined();
		expect(event?.tags?.["database.availability"]).toBeUndefined();
	});
});
