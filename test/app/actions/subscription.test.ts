/** @jest-environment node */
jest.mock("@/server/product-outcomes", () => ({ recordProductOutcome: jest.fn().mockResolvedValue(undefined) }));
export {};

const analyticsAllowed = jest.fn();
const analyticsPrincipal = jest.fn();
jest.mock("@/auth/session-principal", () => ({ getVerifiedSessionPrincipal: (...args: unknown[]) => analyticsPrincipal(...args) }));
jest.mock("@/server/analytics-consent", () => ({ readAnalyticsConsent: (...args: unknown[]) => analyticsAllowed(...args) }));
const stripeCtor = jest.fn();
const subscriptionsList = jest.fn();
const subscriptionsRetrieve = jest.fn();
const findOverdueProSubscription = jest.fn();
jest.mock("@lib/overdueSubscription", () => ({ findOverdueProSubscription: (...args: unknown[]) => findOverdueProSubscription(...args) }));
const subscriptionsUpdate = jest.fn();
const subscriptionsCancel = jest.fn();
const customersCreate = jest.fn();
const checkoutCreate = jest.fn();
const promotionCodesList = jest.fn();
const portalCreate = jest.fn();
const pricesList = jest.fn();

const validateAuth = jest.fn();
const getBaseUrl = jest.fn();
const cookies = jest.fn();
const getActiveCampaigns = jest.fn();
const resolveUserEntitlements = jest.fn();
const requestDatabaseAccountDeletion = jest.fn();
const recoverDatabaseAccountDeletion = jest.fn();
const getDatabaseAccountDeletionOverview = jest.fn();
const prepareDatabaseAccountDataExport = jest.fn();
const tryRateLimit = jest.fn();
const sendAccountDataExport = jest.fn();
const createAccountDataExportToken = jest.fn();

const updateExecute = jest.fn();

const updateBuilder = {
	set: jest.fn(),
	where: jest.fn(),
	returning: jest.fn(),
	execute: (...args: unknown[]) => updateExecute(...args),
};

updateBuilder.set.mockImplementation(() => updateBuilder);
updateBuilder.where.mockImplementation(() => updateBuilder);
updateBuilder.returning.mockImplementation(() => updateBuilder);

const creemRows = jest.fn((): unknown[] => []);
const selectBuilder: Record<string, unknown> = {};
for (const method of ["from", "innerJoin", "leftJoin", "where", "orderBy"]) selectBuilder[method] = () => selectBuilder;
selectBuilder.limit = () => Promise.resolve(creemRows());
selectBuilder.execute = () => Promise.resolve(creemRows());
selectBuilder.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => Promise.resolve(creemRows()).then(resolve, reject);
const db = {
	update: jest.fn(() => updateBuilder),
	select: jest.fn(() => selectBuilder),
};
const usesCreemCheckout = jest.fn().mockResolvedValue(false);
const isMigratingStripeSubscription = jest.fn().mockResolvedValue(false);
const creemClient = { cancelCreemSubscription: jest.fn(), resumeCreemSubscription: jest.fn(), createCreemCheckout: jest.fn(), getCreemPortalLink: jest.fn() };
jest.mock("@/server/billing-migration/settings", () => ({ usesCreemCheckout: (...args: unknown[]) => usesCreemCheckout(...args) }));
jest.mock("@/server/billing-migration/service", () => ({ isMigratingStripeSubscription: (...args: unknown[]) => isMigratingStripeSubscription(...args) }));
jest.mock("@/server/creem/client", () => ({ cancelCreemSubscription: (...args: unknown[]) => creemClient.cancelCreemSubscription(...args), resumeCreemSubscription: (...args: unknown[]) => creemClient.resumeCreemSubscription(...args), createCreemCheckout: (...args: unknown[]) => creemClient.createCreemCheckout(...args), getCreemPortalLink: (...args: unknown[]) => creemClient.getCreemPortalLink(...args) }));
jest.mock("@/server/creem/catalog", () => ({ resolveCreemDisplayPrices: jest.fn(), resolveCreemProduct: jest.fn() }));

jest.mock("stripe", () => ({
	__esModule: true,
	default: function StripeMock(...args: unknown[]) {
		return stripeCtor(...args);
	},
}));

jest.mock("@actions/auth", () => ({
	validateAuth: (...args: unknown[]) => validateAuth(...args),
}));

jest.mock("@actions/utils", () => ({
	getBaseUrl: (...args: unknown[]) => getBaseUrl(...args),
}));

jest.mock("next/headers", () => ({
	cookies: (...args: unknown[]) => cookies(...args),
}));

jest.mock("@/db/client", () => ({
	db,
}));

jest.mock("@/server/campaigns", () => ({
	getActiveCampaigns: (...args: unknown[]) => getActiveCampaigns(...args),
}));

jest.mock("@lib/entitlements", () => ({
	resolveUserEntitlements: (...args: unknown[]) => resolveUserEntitlements(...args),
}));

jest.mock("@/server/account-lifecycle/database", () => ({
	requestDatabaseAccountDeletion: (...args: unknown[]) => requestDatabaseAccountDeletion(...args),
	recoverDatabaseAccountDeletion: (...args: unknown[]) => recoverDatabaseAccountDeletion(...args),
	getDatabaseAccountDeletionOverview: (...args: unknown[]) => getDatabaseAccountDeletionOverview(...args),
	prepareDatabaseAccountDataExport: (...args: unknown[]) => prepareDatabaseAccountDataExport(...args),
}));

jest.mock("@actions/rateLimit", () => ({
	tryRateLimit: (...args: unknown[]) => tryRateLimit(...args),
}));

jest.mock("@/auth/transactional-mail", () => ({
	sendAccountDataExport: (...args: unknown[]) => sendAccountDataExport(...args),
}));

jest.mock("@/auth/account-data-export-token", () => ({
	ACCOUNT_DATA_EXPORT_TTL_MS: 3 * 24 * 60 * 60 * 1000,
	createAccountDataExportToken: (...args: unknown[]) => createAccountDataExportToken(...args),
}));

async function loadSubscription() {
	jest.resetModules();
	return import("@/app/actions/subscription");
}

describe("actions/subscription", () => {
	beforeEach(() => {
		analyticsAllowed.mockResolvedValue(false);
		analyticsPrincipal.mockResolvedValue({ authUserId: "verified-actor" });
		jest.clearAllMocks();
		process.env.STRIPE_SECRET_KEY = "sk_test_123";
		getBaseUrl.mockResolvedValue(new URL("https://clipify.us"));
		validateAuth.mockResolvedValue({
			id: "user-1",
			email: "alice@example.com",
			stripeCustomerId: null,
		});
		getActiveCampaigns.mockResolvedValue({ landing: null, pricing: null, dashboard: null, giftThemes: [] });
		resolveUserEntitlements.mockResolvedValue({ proAccess: false, reverseTrialActive: false });
		tryRateLimit.mockResolvedValue({ success: true });
		prepareDatabaseAccountDataExport.mockResolvedValue({ authUserId: "auth-1", creatorId: "user-1", organizationId: "org-1", email: "alice@example.com" });
		createAccountDataExportToken.mockReturnValue("signed-export-token");
		sendAccountDataExport.mockResolvedValue(undefined);
		requestDatabaseAccountDeletion.mockImplementation(async (input: { choice: string; mutateBilling: (subscription: { id: string; status: string; currentPeriodEnd: Date; cancelAtPeriodEnd: boolean }, choice: string) => Promise<void> }) => {
			await input.mutateBilling({ id: "sub_lifecycle", status: "active", currentPeriodEnd: new Date("2026-10-28T12:00:00.000Z"), cancelAtPeriodEnd: false }, input.choice);
			return { id: "delete_lifecycle", choice: input.choice, status: input.choice === "immediate" ? "suspended" : "scheduled", suspensionAt: "2026-10-28T12:00:00.000Z", purgeEligibleAt: null };
		});
		pricesList.mockResolvedValue({
			data: [
				{ id: "price_current_pro_monthly", lookup_key: "clipify_pro_monthly", unit_amount: 200, currency: "eur", product: "prod_pro" },
				{ id: "price_current_pro_yearly", lookup_key: "clipify_pro_yearly", unit_amount: 2000, currency: "eur", product: "prod_pro" },
				{ id: "price_current_runner_monthly", lookup_key: "clipify_runner_monthly", unit_amount: 300, currency: "eur", product: "prod_runner" },
				{ id: "price_current_runner_yearly", lookup_key: "clipify_runner_yearly", unit_amount: 3000, currency: "eur", product: "prod_runner" },
			],
		});
		cookies.mockResolvedValue({
			get: () => undefined,
		});
		updateExecute.mockResolvedValue([{ id: "user-1" }]);
		stripeCtor.mockReturnValue({
			prices: { list: (...args: unknown[]) => pricesList(...args) },
			subscriptions: { retrieve: (...args: unknown[]) => subscriptionsRetrieve(...args), list: (...args: unknown[]) => subscriptionsList(...args), update: (...args: unknown[]) => subscriptionsUpdate(...args), cancel: (...args: unknown[]) => subscriptionsCancel(...args) },
			customers: { create: (...args: unknown[]) => customersCreate(...args) },
			checkout: { sessions: { create: (...args: unknown[]) => checkoutCreate(...args) } },
			promotionCodes: { list: (...args: unknown[]) => promotionCodesList(...args) },
			billingPortal: { sessions: { create: (...args: unknown[]) => portalCreate(...args) } },
		});
	});

	it("resolves current plan ids through Stripe lookup keys", async () => {
		process.env = { ...process.env, NODE_ENV: "production", APP_ENV: "production" };
		const { getPlans } = await loadSubscription();
		const prodPlans = await getPlans();
		expect(prodPlans.monthly).toBe("price_current_pro_monthly");

		process.env = { ...process.env, NODE_ENV: "development", APP_ENV: "development" };
		const devPlans = await getPlans();
		expect(devPlans.monthly).toBe("price_current_pro_monthly");
	});

	it("checks existing subscriptions based on blocking statuses", async () => {
		const { checkIfSubscriptionExists } = await loadSubscription();
		await expect(checkIfSubscriptionExists()).resolves.toBe(false);

		validateAuth.mockResolvedValue({
			id: "user-1",
			email: "alice@example.com",
			stripeCustomerId: "cus_123",
		});
		subscriptionsList.mockResolvedValue({
			data: [{ status: "canceled" }, { status: "active" }],
		});
		await expect(checkIfSubscriptionExists()).resolves.toBe(true);
	});

	it.each([false, true])("includes the recognized feature in Stripe metadata only with current consent: %s", async (allowed) => {
		analyticsAllowed.mockResolvedValue(allowed);
		validateAuth.mockResolvedValue({ id: "user-1", email: "alice@example.com", stripeCustomerId: "cus_analytics" });
		checkoutCreate.mockResolvedValue({ id: "cs_feature", url: "https://checkout.stripe.test/feature" });
		const { generateCheckout } = await loadSubscription();
		await generateCheckout(["pro" as never], "monthly", undefined, "upgrade_modal", { analyticsFeature: "theme_studio" });
		const params = checkoutCreate.mock.calls[0][0];
		expect(params.metadata.analyticsFeature).toBe(allowed ? "theme_studio" : undefined);
		expect(params.subscription_data.metadata.analyticsFeature).toBe(allowed ? "theme_studio" : undefined);
	});
	it("asks for a confirmed email before anything reaches Stripe", async () => {
		validateAuth.mockResolvedValue({ id: "user-1", email: "reported@example.com", emailUnconfirmed: true });
		const { generateCheckout } = await loadSubscription();
		await expect(generateCheckout(["pro" as never], "monthly")).resolves.toMatchObject({ success: false, code: "EMAIL_CONFIRMATION_REQUIRED" });
		expect(customersCreate).not.toHaveBeenCalled();
		expect(checkoutCreate).not.toHaveBeenCalled();
	});
	it("continues checkout if optional analytics identity lookup fails", async () => {
		analyticsPrincipal.mockRejectedValue(new Error("optional authority unavailable"));
		validateAuth.mockResolvedValue({ id: "user-1", email: "alice@example.com", stripeCustomerId: "cus_analytics" });
		checkoutCreate.mockResolvedValue({ id: "cs_feature", url: "https://checkout.stripe.test/feature" });
		const { generateCheckout } = await loadSubscription();
		await expect(generateCheckout(["pro" as never], "monthly", undefined, "upgrade_modal", { analyticsFeature: "theme_studio" })).resolves.toBe("https://checkout.stripe.test/feature");
		expect(checkoutCreate.mock.calls[0][0].metadata).not.toHaveProperty("analyticsFeature");
	});

	it("creates a checkout session and persists customer id when needed", async () => {
		customersCreate.mockResolvedValue({ id: "cus_new" });
		checkoutCreate.mockResolvedValue({ id: "cs_fixture", url: "https://checkout.stripe.test/session-1" });

		const { generatePaymentLink } = await loadSubscription();
		const result = await generatePaymentLink("monthly", "/dashboard/settings", "upgrade_modal");

		expect(customersCreate).toHaveBeenCalledWith(
			expect.objectContaining({
				email: "alice@example.com",
				metadata: expect.objectContaining({ userId: "user-1" }),
			}),
		);
		expect(db.update).toHaveBeenCalled();
		expect(jest.requireMock("@/server/product-outcomes").recordProductOutcome).toHaveBeenCalledWith(expect.objectContaining({ outcome: "checkout_created", creatorId: "user-1", key: "cs_fixture" }));
		expect(checkoutCreate).toHaveBeenCalledWith(
			expect.objectContaining({
				customer: "cus_new",
				cancel_url: "https://clipify.us/dashboard/settings?checkout=cancelled",
			}),
		);
		expect(result).toBe("https://checkout.stripe.test/session-1");
	});

	it.each<{ cycles: Array<"monthly" | "yearly">; fallback: "monthly" | "yearly"; expected: string }>([
		{ cycles: ["monthly"], fallback: "yearly", expected: "monthly" },
		{ cycles: ["yearly"], fallback: "monthly", expected: "yearly" },
		{ cycles: ["monthly", "yearly"], fallback: "yearly", expected: "mixed" },
	])("records the selected $expected cadence instead of the fallback", async ({ cycles, fallback, expected }) => {
		validateAuth.mockResolvedValue({ id: "user-1", email: "alice@example.com", stripeCustomerId: "cus_123" });
		subscriptionsList.mockResolvedValue({ data: [] });
		checkoutCreate.mockResolvedValue({ id: "cs_cadence", url: "https://checkout.stripe.test/cadence" });
		const { generateCheckout } = await loadSubscription();
		await generateCheckout(cycles.map((billingCycle) => ({ product: "pro", billingCycle })) as never, fallback);
		expect(checkoutCreate).toHaveBeenCalledWith(
			expect.objectContaining({
				line_items: cycles.map((cycle) => ({ price: `price_current_pro_${cycle}`, quantity: 1 })),
				metadata: expect.objectContaining({ billingCycle: expected, billingCycles: cycles.map((cycle) => `pro:${cycle}`).join(",") }),
			}),
		);
		expect(jest.requireMock("@/server/product-outcomes").recordProductOutcome).toHaveBeenCalledWith(expect.objectContaining({ outcome: "checkout_created", metadata: { cycle: expected, source: "upgrade_modal" } }));
	});

	it("keeps caller supplied checkout redirects on the Clipify origin", async () => {
		validateAuth.mockResolvedValue({ id: "user-1", email: "alice@example.com", stripeCustomerId: "cus_123" });
		checkoutCreate.mockResolvedValue({ id: "cs_fixture", url: "https://checkout.stripe.test/session-1" });
		const { generateCheckout } = await loadSubscription();
		await generateCheckout(["pro" as never], "yearly", undefined, undefined, { successUrl: "https://evil.example/success", cancelUrl: "//evil.example/cancel" });
		expect(checkoutCreate).toHaveBeenCalledWith(expect.objectContaining({ success_url: "https://clipify.us/dashboard/settings", cancel_url: "https://clipify.us/dashboard/settings?checkout=cancelled" }));
	});

	it("allows purchasing paid Pro while a reverse trial is active", async () => {
		resolveUserEntitlements.mockResolvedValue({
			proAccess: true,
			reverseTrialActive: true,
			source: "reverse_trial",
		});
		customersCreate.mockResolvedValue({ id: "cus_reverse_trial" });
		checkoutCreate.mockResolvedValue({ url: "https://checkout.stripe.test/reverse-trial-upgrade" });

		const { generatePaymentLink } = await loadSubscription();
		await expect(generatePaymentLink("yearly", "/dashboard/settings", "pricing_page")).resolves.toBe("https://checkout.stripe.test/reverse-trial-upgrade");

		expect(checkoutCreate).toHaveBeenCalledWith(expect.objectContaining({ mode: "subscription", customer: "cus_reverse_trial" }));
	});

	it("does not sell a duplicate Pro subscription over a non-trial grant", async () => {
		resolveUserEntitlements.mockResolvedValue({
			proAccess: true,
			reverseTrialActive: false,
			hasActiveGrant: true,
			source: "grant",
		});

		const { generatePaymentLink } = await loadSubscription();
		await expect(generatePaymentLink("monthly", "/dashboard/settings", "pricing_page")).rejects.toThrow("You already own every selected product");
		expect(checkoutCreate).not.toHaveBeenCalled();
		expect(customersCreate).not.toHaveBeenCalled();
	});

	it.each([true, false])("applies the code of the campaign without an offer cookie, on the pricing pages=%s", async (isOnPricing) => {
		validateAuth.mockResolvedValue({ id: "user-1", email: "alice@example.com", stripeCustomerId: "cus_existing" });
		subscriptionsList.mockResolvedValue({ data: [] });
		getActiveCampaigns.mockResolvedValue({ pricing: isOnPricing ? { slug: "summer", code: "SUMMER" } : null });
		promotionCodesList.mockResolvedValue({ data: [{ id: "promo_campaign" }] });
		checkoutCreate.mockReset().mockResolvedValue({ id: "cs_campaign", url: "https://checkout.stripe.test/campaign" });
		const { generatePaymentLink } = await loadSubscription();
		await expect(generatePaymentLink("yearly")).resolves.toBe("https://checkout.stripe.test/campaign");
		if (isOnPricing) {
			expect(promotionCodesList).toHaveBeenCalledWith({ code: "SUMMER", limit: 1 });
			expect(checkoutCreate).toHaveBeenCalledWith(expect.objectContaining({ discounts: [{ promotion_code: "promo_campaign" }] }));
		} else {
			expect(promotionCodesList).not.toHaveBeenCalled();
			expect(checkoutCreate).toHaveBeenCalledWith(expect.objectContaining({ allow_promotion_codes: true }));
		}
	});

	describe("during the overlap after moving to Creem", () => {
		const periodEnd = new Date("2027-02-07T00:00:00.000Z");
		const row = (provider: "stripe" | "creem", cancelAtPeriodEnd: boolean) => ({
			subscription: { id: `sub_${provider}`, provider, status: "active", cancelAtPeriodEnd, currentPeriodEnd: periodEnd },
			item: { productKey: "pro", billingInterval: "month", unitAmount: 299, currency: "eur" },
		});

		beforeEach(() => {
			creemRows.mockReturnValue([row("stripe", true), row("creem", false)]);
			creemClient.cancelCreemSubscription.mockReset();
			creemClient.resumeCreemSubscription.mockReset();
		});
		afterEach(() => creemRows.mockReset().mockReturnValue([]));

		it("shows Pro once, as the continuing Creem subscription", async () => {
			const { getBillingOverview } = await loadSubscription();
			const overview = await getBillingOverview();
			expect(overview.provider).toBe("creem");
			expect(overview.products).toEqual([expect.objectContaining({ key: "pro", cancelAtPeriodEnd: false })]);
		});

		it("cancels and resumes the Creem subscription, never the old Stripe one", async () => {
			const { scheduleProductCancellation } = await loadSubscription();
			await expect(scheduleProductCancellation("pro" as never, true)).resolves.toEqual({ success: true });
			expect(creemClient.cancelCreemSubscription).toHaveBeenCalledWith("sub_creem", "scheduled");
			await expect(scheduleProductCancellation("pro" as never, false)).resolves.toEqual({ success: true });
			expect(creemClient.resumeCreemSubscription).toHaveBeenCalledWith("sub_creem");
			expect(subscriptionsUpdate).not.toHaveBeenCalled();
		});
	});

	describe("Creem checkout for a new subscriber", () => {
		const creemError = (statusCode: number) => Object.assign(new Error("Creem rejected the checkout"), { statusCode });

		beforeEach(() => {
			usesCreemCheckout.mockResolvedValueOnce(true);
			creemClient.createCreemCheckout.mockReset().mockResolvedValue({ id: "ch_1", checkoutUrl: "https://creem.test/ch_1" });
			cookies.mockResolvedValue({ get: () => ({ value: " summer25 " }) });
		});

		async function checkout(cycle: "monthly" | "yearly") {
			const { generatePaymentLink } = await loadSubscription();
			const { resolveCreemProduct } = await import("@/server/creem/catalog");
			jest.mocked(resolveCreemProduct).mockImplementation(async (_product, billingCycle) => ({ productId: `prod_${billingCycle}` }) as never);
			return generatePaymentLink(cycle, "/dashboard/settings", "pricing_page");
		}

		it.each(["monthly", "yearly"] as const)("opens the %s plan for the signed-in user with the saved offer", async (cycle) => {
			await expect(checkout(cycle)).resolves.toBe("https://creem.test/ch_1");
			expect(creemClient.createCreemCheckout).toHaveBeenCalledTimes(1);
			expect(creemClient.createCreemCheckout).toHaveBeenCalledWith(expect.objectContaining({ productId: `prod_${cycle}`, email: "alice@example.com", discountCode: "SUMMER25", successUrl: "https://clipify.us/dashboard/settings", metadata: expect.objectContaining({ userId: "user-1", billingCycle: cycle }) }));
			expect(checkoutCreate).not.toHaveBeenCalled();
		});

		it.each([400, 404])("continues at the normal price when Creem rejects the offer with %s", async (statusCode) => {
			creemClient.createCreemCheckout.mockRejectedValueOnce(creemError(statusCode));
			await expect(checkout("monthly")).resolves.toBe("https://creem.test/ch_1");
			expect(creemClient.createCreemCheckout).toHaveBeenCalledTimes(2);
			expect(creemClient.createCreemCheckout.mock.calls[1][0]).not.toHaveProperty("discountCode");
		});

		it("applies the code of the running campaign by itself", async () => {
			cookies.mockResolvedValue({ get: () => undefined });
			getActiveCampaigns.mockResolvedValue({ pricing: { slug: "spring", code: "SPRING50" } });
			await checkout("yearly");
			expect(creemClient.createCreemCheckout).toHaveBeenCalledTimes(1);
			expect(creemClient.createCreemCheckout).toHaveBeenCalledWith(expect.objectContaining({ discountCode: "SPRING50", metadata: expect.objectContaining({ campaignSlug: "spring" }) }));
		});

		it("tries the saved offer, then the campaign, then the normal price", async () => {
			getActiveCampaigns.mockResolvedValue({ pricing: { slug: "spring", code: "SPRING50" } });
			creemClient.createCreemCheckout.mockRejectedValueOnce(creemError(404)).mockRejectedValueOnce(creemError(400));
			await expect(checkout("monthly")).resolves.toBe("https://creem.test/ch_1");
			expect(creemClient.createCreemCheckout.mock.calls.map(([input]) => [input.discountCode, input.metadata.campaignSlug])).toEqual([
				["SUMMER25", undefined],
				["SPRING50", "spring"],
				[undefined, undefined],
			]);
		});

		it("does not retry when Creem itself is down", async () => {
			creemClient.createCreemCheckout.mockRejectedValueOnce(creemError(503));
			await expect(checkout("monthly")).rejects.toThrow("Creem rejected the checkout");
			expect(creemClient.createCreemCheckout).toHaveBeenCalledTimes(1);
		});

		it("does not retry a rejected checkout that had no offer", async () => {
			cookies.mockResolvedValue({ get: () => undefined });
			creemClient.createCreemCheckout.mockRejectedValueOnce(creemError(400));
			await expect(checkout("monthly")).rejects.toThrow("Creem rejected the checkout");
			expect(creemClient.createCreemCheckout).toHaveBeenCalledTimes(1);
		});
	});

	it("retries checkout without promo discount when code is not redeemable", async () => {
		validateAuth.mockResolvedValue({
			id: "user-1",
			email: "alice@example.com",
			stripeCustomerId: "cus_existing",
		});
		cookies.mockResolvedValue({
			get: (name: string) => (name === "offer" ? { value: "PROMO1" } : undefined),
		});
		promotionCodesList.mockResolvedValue({
			data: [{ id: "promo_1" }],
		});
		checkoutCreate
			.mockRejectedValueOnce({
				code: "promotion_code_not_redeemable",
				message: "promotion code cannot be redeemed",
			})
			.mockResolvedValueOnce({ url: "https://checkout.stripe.test/session-fallback" });

		const { generatePaymentLink } = await loadSubscription();
		const result = await generatePaymentLink("yearly");

		expect(checkoutCreate).toHaveBeenCalledTimes(2);
		expect(checkoutCreate.mock.calls[0]?.[0]).toEqual(expect.objectContaining({ discounts: [{ promotion_code: "promo_1" }] }));
		expect(checkoutCreate.mock.calls[1]?.[0]).toEqual(expect.objectContaining({ allow_promotion_codes: true }));
		expect(result).toBe("https://checkout.stripe.test/session-fallback");
	});

	it("returns portal links and enforces customer requirement", async () => {
		const { getPortalLink } = await loadSubscription();
		await expect(getPortalLink()).rejects.toThrow("User does not have a Stripe customer ID");

		validateAuth.mockResolvedValue({
			id: "user-1",
			email: "alice@example.com",
			stripeCustomerId: "cus_123",
		});
		portalCreate.mockResolvedValue({ url: "https://billing.stripe.test/portal" });
		await expect(getPortalLink()).resolves.toBe("https://billing.stripe.test/portal");
	});

	it("defaults lifecycle billing to paid-through cancellation and supports explicit immediate cancellation", async () => {
		subscriptionsUpdate.mockResolvedValue({});
		subscriptionsCancel.mockResolvedValue({});
		const { requestAccountDeletion } = await loadSubscription();

		await expect(requestAccountDeletion("paid_through")).resolves.toMatchObject({ status: "scheduled" });
		expect(subscriptionsUpdate).toHaveBeenCalledWith("sub_lifecycle", { cancel_at_period_end: true });

		await expect(requestAccountDeletion("immediate")).resolves.toMatchObject({ status: "suspended" });
		expect(subscriptionsCancel).toHaveBeenCalledWith("sub_lifecycle");
	});
	it("returns verification requirements without sending mail, consuming export quota or changing billing", async () => {
		const { requestAccountDataExport, requestAccountDeletion, recoverAccountDeletion } = await loadSubscription();
		prepareDatabaseAccountDataExport.mockRejectedValueOnce(new Error("RECENT_AUTH_REQUIRED"));
		requestDatabaseAccountDeletion.mockRejectedValueOnce(new Error("RECENT_AUTH_REQUIRED"));
		recoverDatabaseAccountDeletion.mockRejectedValueOnce(new Error("RECENT_AUTH_REQUIRED"));
		await expect(requestAccountDataExport()).resolves.toEqual({ success: false, code: "REAUTHENTICATION_REQUIRED" });
		await expect(requestAccountDeletion("paid_through")).resolves.toEqual({ success: false, code: "REAUTHENTICATION_REQUIRED" });
		await expect(recoverAccountDeletion("00000000-0000-4000-8000-000000000001")).resolves.toEqual({ success: false, code: "REAUTHENTICATION_REQUIRED" });
		expect(sendAccountDataExport).not.toHaveBeenCalled();
		expect(tryRateLimit).not.toHaveBeenCalled();
		expect(subscriptionsUpdate).not.toHaveBeenCalled();
		expect(subscriptionsCancel).not.toHaveBeenCalled();
	});

	it("rejects an invalid account deletion choice before loading the database boundary", async () => {
		const { requestAccountDeletion } = await loadSubscription();
		await expect(requestAccountDeletion("later" as never)).rejects.toThrow("INVALID_DELETION_CHOICE");
		expect(requestDatabaseAccountDeletion).not.toHaveBeenCalled();
	});

	it("emails a three-day account export link after recent authentication", async () => {
		const { requestAccountDataExport } = await loadSubscription();
		const result = await requestAccountDataExport();

		expect(tryRateLimit).toHaveBeenCalledWith({ key: "account-data-export", points: 3, duration: 86_400, identifier: "auth-1" });
		expect(createAccountDataExportToken).toHaveBeenCalledWith(expect.objectContaining({ authUserId: "auth-1", creatorId: "user-1", organizationId: "org-1", now: expect.any(Date) }));
		expect(sendAccountDataExport).toHaveBeenCalledWith(expect.objectContaining({ email: "alice@example.com", downloadUrl: "https://clipify.us/api/account/export?token=signed-export-token", expiresAt: expect.any(Date) }));
		expect(new Date((result as { expiresAt: string }).expiresAt).getTime()).toBeGreaterThan(Date.now() + 2 * 24 * 60 * 60 * 1000);
	});

	it("prepares exports without contacting the real mail provider in the E2E environment", async () => {
		process.env.APP_ENV = "test";
		process.env.E2E_TEST_MODE = "true";
		try {
			const { requestAccountDataExport } = await loadSubscription();
			await expect(requestAccountDataExport()).resolves.toMatchObject({ email: "alice@example.com" });
			expect(sendAccountDataExport).not.toHaveBeenCalled();
		} finally {
			delete process.env.APP_ENV;
			delete process.env.E2E_TEST_MODE;
		}
	});

	it("rate limits account export emails", async () => {
		tryRateLimit.mockResolvedValueOnce({ success: false });
		const { requestAccountDataExport } = await loadSubscription();

		await expect(requestAccountDataExport()).resolves.toEqual({ success: false, code: "EXPORT_RATE_LIMITED" });
		expect(sendAccountDataExport).not.toHaveBeenCalled();
	});
	describe("payment recovery", () => {
		beforeEach(() => {
			validateAuth.mockResolvedValue({ id: "user-1", stripeCustomerId: "cus_owner" });
			findOverdueProSubscription.mockResolvedValue({ id: "sub_overdue" });
		});

		it("opens the Stripe invoice for an outstanding Pro payment", async () => {
			const url = "https://invoice.stripe.com/test";
			subscriptionsRetrieve.mockResolvedValue({ customer: "cus_owner", status: "past_due", latest_invoice: { status: "open", amount_remaining: 200, customer: "cus_owner", hosted_invoice_url: url } });
			const { getPaymentRecoveryLink } = await loadSubscription();
			await expect(getPaymentRecoveryLink()).resolves.toEqual({ url });
			expect(findOverdueProSubscription).toHaveBeenCalledWith("user-1");
			expect(portalCreate).not.toHaveBeenCalled();
		});

		it.each([
			["cus_owner", "active"],
			["cus_other", "past_due"],
		])("ignores a nonpayable or mismatched subscription (%s, %s)", async (customer, status) => {
			subscriptionsRetrieve.mockResolvedValue({ customer, status });
			const { getPaymentRecoveryLink } = await loadSubscription();
			await expect(getPaymentRecoveryLink()).resolves.toEqual({ error: "not_due" });
			expect(portalCreate).not.toHaveBeenCalled();
		});

		it("falls back to the owning customer's billing portal if there is no payable invoice link", async () => {
			subscriptionsRetrieve.mockResolvedValue({ customer: "cus_owner", status: "unpaid", latest_invoice: null });
			portalCreate.mockResolvedValue({ url: "https://billing.stripe.com/test" });
			const { getPaymentRecoveryLink } = await loadSubscription();
			await expect(getPaymentRecoveryLink()).resolves.toEqual({ url: "https://billing.stripe.com/test" });
			expect(portalCreate).toHaveBeenCalledWith({ customer: "cus_owner", return_url: "https://clipify.us/dashboard/settings?tab=billing" });
		});

		it("does not look up invoices while impersonating an owner", async () => {
			validateAuth.mockResolvedValue({ id: "user-1", stripeCustomerId: "cus_owner", adminView: { active: true } });
			const { getPaymentRecoveryLink } = await loadSubscription();
			await expect(getPaymentRecoveryLink()).resolves.toEqual({ error: "not_due" });
			expect(findOverdueProSubscription).not.toHaveBeenCalled();
		});
	});
});
