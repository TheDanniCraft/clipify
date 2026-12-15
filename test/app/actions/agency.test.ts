/** @jest-environment node */

const provisionDatabaseAgency = jest.fn();
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("next/navigation", () => ({
	redirect: (url: string) => {
		throw new Error(`redirect:${url}`);
	},
}));
jest.mock("@/server/agencies/database", () => ({ provisionDatabaseAgency: (...args: unknown[]) => provisionDatabaseAgency(...args) }));
jest.mock("@/server/agencies/access", () => ({}));
jest.mock("@/server/agencies/billing", () => ({}));

import { provisionAgencyFormAction } from "@/app/actions/agency";

const original = process.env.AGENCY_STRIPE_BILLING_ENABLED;
beforeEach(() => {
	provisionDatabaseAgency.mockReset().mockResolvedValue({ invitationId: "invite-1", emailSent: true });
});
afterEach(() => {
	if (original === undefined) delete process.env.AGENCY_STRIPE_BILLING_ENABLED;
	else process.env.AGENCY_STRIPE_BILLING_ENABLED = original;
});

it.each([undefined, "false"])("refuses to provision an agency while Stripe agency billing is paused (%s)", async (flag) => {
	if (flag === undefined) delete process.env.AGENCY_STRIPE_BILLING_ENABLED;
	else process.env.AGENCY_STRIPE_BILLING_ENABLED = flag;
	await expect(provisionAgencyFormAction(new FormData())).rejects.toThrow("redirect:/admin/agencies?error=agency_billing_paused");
	expect(provisionDatabaseAgency).not.toHaveBeenCalled();
});

it("provisions an agency when Stripe agency billing is enabled", async () => {
	process.env.AGENCY_STRIPE_BILLING_ENABLED = "true";
	const form = new FormData();
	form.set("name", "Example agency");
	await expect(provisionAgencyFormAction(form)).rejects.toThrow("redirect:/admin/agencies?created=1&invitationId=invite-1&emailSent=1");
	expect(provisionDatabaseAgency).toHaveBeenCalledWith(expect.objectContaining({ name: "Example agency" }));
});
