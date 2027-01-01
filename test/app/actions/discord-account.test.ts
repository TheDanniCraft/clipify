/** @jest-environment node */
const [getSession, linkSocialAccount, available, linked, unlink] = [jest.fn(), jest.fn(), jest.fn(), jest.fn(), jest.fn()];
jest.mock("next/headers", () => ({ headers: async () => new Headers() }));
jest.mock("@/auth/config", () => ({ auth: { api: { getSession: (...args: unknown[]) => getSession(...args), linkSocialAccount: (...args: unknown[]) => linkSocialAccount(...args) } } }));
jest.mock("@/auth/autopost-providers", () => ({ availableAutopostProviders: () => ({ discord: available() }) }));
jest.mock("@/server/autopost/discord-person", () => ({ isDiscordPersonLinked: (...args: unknown[]) => linked(...args), unlinkDiscordPerson: (...args: unknown[]) => unlink(...args) }));
import { connectDiscordAccount, disconnectDiscordAccount, readDiscordAccount } from "@/app/actions/discord-account";

beforeEach(() => {
	getSession.mockReset().mockResolvedValue({ user: { id: "actor" } });
	linkSocialAccount.mockReset();
	available.mockReset().mockReturnValue(true);
	linked.mockReset().mockResolvedValue(true);
	unlink.mockReset();
});

it("asks Discord only who the person is", async () => {
	linkSocialAccount.mockResolvedValue({ url: "https://discord.com/api/oauth2/authorize?client_id=1&state=s&scope=identify+bot+applications.commands&permissions=52224" });
	const result = await connectDiscordAccount();
	expect(result.success && Object.fromEntries(new URL(result.url).searchParams)).toEqual({ client_id: "1", state: "s", scope: "identify" });
	expect(linkSocialAccount.mock.calls[0][0].body).toMatchObject({ provider: "discord", additionalData: { discordPerson: true } });
	linkSocialAccount.mockRejectedValue(new Error("down"));
	expect(await connectDiscordAccount()).toMatchObject({ success: false });
});

it("needs a login and a bot", async () => {
	expect(await readDiscordAccount()).toEqual({ available: true, linked: true });
	expect(await disconnectDiscordAccount()).toEqual({ success: true });
	expect(unlink).toHaveBeenCalledWith("actor");
	available.mockReturnValue(false);
	expect(await readDiscordAccount()).toEqual({ available: false, linked: false });
	expect(await connectDiscordAccount()).toMatchObject({ success: false });
	getSession.mockResolvedValue(null);
	expect(await readDiscordAccount()).toEqual({ available: false, linked: false });
	expect(await connectDiscordAccount()).toMatchObject({ success: false });
	expect(await disconnectDiscordAccount()).toMatchObject({ success: false });
	expect(linkSocialAccount).not.toHaveBeenCalled();
});
