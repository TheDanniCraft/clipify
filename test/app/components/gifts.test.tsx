import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

const getOwn = jest.fn();
const buy = jest.fn();
const redeem = jest.fn();
const open = jest.fn();
const startCard = jest.fn();
const saveMessage = jest.fn();
const refresh = jest.fn();
jest.mock("@actions/gifts", () => ({ getOwnGifts: () => getOwn(), saveGiftMessage: (...args: unknown[]) => saveMessage(...args), createFreeGift: (...args: unknown[]) => redeem(...args), buyGift: (...args: unknown[]) => buy(...args), openGiftAction: (code: string) => open(code), startCardGift: (code: string) => startCard(code) }));
jest.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

import GiftButton from "@components/gift/giftButton";
import OpenGift, { type GiftResult, type GiftView } from "@components/gift/openGift";

const url = "https://clipify.us/gift/ABCD-EFGH-JKMN";
const period = { startsAt: "2026-12-25T10:00:00Z", endsAt: "2027-01-25T10:00:00Z" };
const present = { url, months: 1, message: "", theme: "christmas", isClaimed: false };
const freeGift = { id: "grant-1", months: 1, theme: "christmas" as string | null };
const options = [
	{ months: 1, formatted: "€2.99" },
	{ months: 3, formatted: "€8.97" },
	{ months: 12, formatted: "€29.99" },
];
const writeText = jest.fn();

beforeEach(() => {
	jest.resetAllMocks();
	writeText.mockResolvedValue(undefined);
	Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
	open.mockResolvedValue({ ok: true, period });
});

describe("giving Pro", () => {
	const openDialog = async (own: unknown, name: string) => {
		getOwn.mockResolvedValue({ free: [], gifts: [], options: [], campaign: null, ...(own as object) });
		render(<GiftButton />);
		fireEvent.click(await screen.findByRole("button", { name }));
	};

	it("stays hidden with nothing to give", async () => {
		getOwn.mockResolvedValue({ free: [], gifts: [], options: [] });
		const { container } = render(<GiftButton />);
		await waitFor(() => expect(getOwn).toHaveBeenCalled());
		expect(container).toBeEmptyDOMElement();
	});

	it("turns a free gift into a link on a click, and copies it", async () => {
		redeem.mockResolvedValueOnce(null).mockResolvedValueOnce(present);
		await openDialog({ free: [freeGift] }, "Give a present");
		expect(screen.getByText("You have a free gift")).toBeInTheDocument();
		expect(screen.getByText(/^Merry Christmas! Give 1 month/)).toBeInTheDocument();
		expect(screen.queryByText("Theme")).not.toBeInTheDocument();
		expect(redeem).not.toHaveBeenCalled();
		fireEvent.click(screen.getByRole("button", { name: "Create gift link" }));
		expect(await screen.findByRole("alert")).toHaveTextContent("wasn't created");
		fireEvent.click(screen.getByRole("button", { name: "Create gift link" }));
		expect(await screen.findByText("Your gift is ready to send")).toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: "Copy gift link" }));
		expect(await screen.findByRole("button", { name: "Copied" })).toBeInTheDocument();
		expect(writeText).toHaveBeenCalledWith(url);
		expect(screen.getByRole("button", { name: "Gift Pro", hidden: true })).toBeInTheDocument();
	});

	it("counts several free gifts, and gives the plain look when no theme is fixed", async () => {
		redeem.mockResolvedValue({ ...present, theme: "classic" });
		await openDialog({ free: [{ ...freeGift, theme: null }, freeGift] }, "Give a present");
		expect(screen.getByText("You have 2 free gifts")).toBeInTheDocument();
		expect(screen.queryByText("Theme")).not.toBeInTheDocument();
		expect(screen.queryByText(/Merry Christmas/)).not.toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: "Create gift link" }));
		fireEvent.click(await screen.findByText("Give another free gift"));
		expect(redeem).toHaveBeenCalledWith("grant-1", "classic");
		expect(screen.getByText("You have a free gift")).toBeInTheDocument();
	});

	it("sells gifts in the look and words of the running campaign, next to the classic one", async () => {
		buy.mockResolvedValue({ ok: false });
		const options = [{ months: 3, formatted: "€8.97" }];
		await openDialog({ options, campaign: { theme: "valentine", title: null, text: "Only until Sunday." } }, "Gift Pro");
		expect(screen.getByText("Give your +1 Clipify Pro")).toBeInTheDocument();
		expect(screen.getByText(/^Only until Sunday. You get a link/)).toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: "Continue to checkout" }));
		expect(await screen.findByRole("alert")).toBeInTheDocument();
		expect(buy).toHaveBeenLastCalledWith(3, "valentine");
		expect(screen.getByText("Theme")).toBeInTheDocument();
		expect(screen.getByText("Classic")).toBeInTheDocument();
		expect(screen.queryByText("Christmas")).not.toBeInTheDocument();
	});

	it("opens directly from its own address, once", async () => {
		window.history.replaceState(null, "", "/dashboard?gift=1&tab=x");
		getOwn.mockResolvedValue({ free: [freeGift], gifts: [], options: [] });
		render(<GiftButton />);
		expect(await screen.findByText("You have a free gift")).toBeInTheDocument();
		expect(window.location.search).toBe("?tab=x");
		window.history.replaceState(null, "", "/");
	});

	it("helps when the browser blocks copying", async () => {
		writeText.mockRejectedValue(new Error("denied"));
		redeem.mockResolvedValue(present);
		await openDialog({ free: [freeGift] }, "Give a present");
		fireEvent.click(screen.getByRole("button", { name: "Create gift link" }));
		fireEvent.click(await screen.findByRole("button", { name: "Copy gift link" }));
		expect(await screen.findByRole("alert")).toHaveTextContent("Select the link above");
	});

	it("shows the price of three months first and explains a failed checkout", async () => {
		buy.mockResolvedValue({ ok: false });
		await openDialog({ gifts: [], options }, "Gift Pro");
		expect(screen.getByText("€8.97")).toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: "Continue to checkout" }));
		expect(await screen.findByRole("alert")).toHaveTextContent("didn't open");
		expect(buy).toHaveBeenCalledWith(3, "classic");
	});

	it("shows whether earlier gifts were claimed", async () => {
		await openDialog(
			{
				gifts: [
					{ ...present, months: 3 },
					{ ...present, url: `${url}2`, isClaimed: true },
				],
				options: [],
			},
			"Gift Pro",
		);
		expect(screen.getByText("Not claimed yet")).toBeInTheDocument();
		expect(screen.getByText("Claimed")).toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
		await waitFor(() => expect(writeText).toHaveBeenCalledWith(url));
	});
});

describe("the gift page", () => {
	const show = (view: GiftView, extra: { message?: string; startsInPreview?: boolean; result?: GiftResult; renewsAt?: string; theme?: "valentine" } = {}) => render(<OpenGift code='ABCD-EFGH-JKMN' url={url} sender='Daniel' months={1} view={view} {...extra} />);
	const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

	it("speaks the language of its theme", () => {
		show("ready", { theme: "valentine" });
		expect(screen.getByRole("heading")).toHaveTextContent("Daniel sent you a Valentine's present");
	});

	it("brings visitors back to the gift after they sign in", () => {
		show("signed-out");
		expect(screen.getByRole("heading")).toHaveTextContent("Daniel sent you a present");
		expect(screen.getByRole("link", { name: /Sign in with Twitch/ })).toHaveAttribute("href", "/login?returnUrl=%2Fgift%2FABCD-EFGH-JKMN");
	});

	it("unwraps with five taps, and only the last one opens the gift", async () => {
		show("ready");
		for (let tap = 0; tap < 4; tap++) press("Unwrap the present");
		expect(screen.getByRole("status")).toHaveTextContent("One more tap!");
		expect(open).not.toHaveBeenCalled();
		press("Unwrap the present");
		expect(await screen.findByText("1 month of Pro is yours")).toHaveFocus();
		expect(open).toHaveBeenCalledTimes(1);
	});

	it("can be tried again after a problem", async () => {
		open.mockRejectedValueOnce(new Error("offline"));
		show("ready");
		press("Just open it");
		expect(await screen.findByRole("alert")).toHaveTextContent("still wrapped");
		press("Unwrap the present");
		expect(await screen.findByText("1 month of Pro is yours")).toHaveFocus();
	});

	it("tells someone who pays that the time is saved", async () => {
		open.mockResolvedValue({ ok: true, period: null });
		show("ready");
		press("Just open it");
		expect(await screen.findByText("1 month of Pro, saved for you")).toBeInTheDocument();
		expect(screen.getByText(/will start when your plan ends/)).toBeInTheDocument();
	});

	it("says what a card gift costs later before it opens the checkout", async () => {
		startCard.mockResolvedValueOnce({ ok: false, code: "FAILED" }).mockResolvedValueOnce({ ok: false, code: "ALREADY_PRO" });
		open.mockResolvedValue({ ok: true, period: null });
		show("ready", { renewsAt: "€2.99" });
		expect(screen.getByText(/After that it's €2.99 a month until you cancel. You need a card/)).toBeInTheDocument();
		press("Continue to checkout");
		expect(await screen.findByRole("alert")).toHaveTextContent("didn't work");
		expect(open).not.toHaveBeenCalled();
		press("Continue to checkout");
		expect(await screen.findByText("1 month of Pro, saved for you")).toBeInTheDocument();
	});

	it("saves the sender's message and shows it in a preview that opens nothing", async () => {
		saveMessage.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
		show("own");
		expect(screen.getByText(/You can't open your own gift/)).toBeInTheDocument();
		const field = screen.getByPlaceholderText("Have fun with it!");
		fireEvent.change(field, { target: { value: "Have fun" } });
		fireEvent.blur(field);
		expect(await screen.findByRole("alert")).toHaveTextContent("wasn't saved");
		press("Try again");
		expect(await screen.findByText(/^Saved/)).toBeInTheDocument();
		expect(saveMessage).toHaveBeenLastCalledWith("ABCD-EFGH-JKMN", "Have fun");

		press("See what your friend will see");
		expect(screen.queryByText("Have fun")).not.toBeInTheDocument();
		press("Just open it");
		expect(await screen.findByRole("heading", { name: "Have fun" })).toHaveFocus();
		expect(screen.getByText("From Daniel")).toBeInTheDocument();
		expect(open).not.toHaveBeenCalled();
		press("Back to your gift");
		expect(screen.getByRole("button", { name: "Copy gift link" })).toBeInTheDocument();
	});

	it("keeps the ribbon off when an opened gift is loaded again", () => {
		show("ready", { result: { isSaved: false, period } });
		expect(screen.getByTestId("ribbon")).toHaveStyle({ opacity: "0" });
	});

	it("gives the buyer their link, and waits for the payment before that", () => {
		jest.useFakeTimers();
		const { unmount } = show("unpaid");
		expect(screen.queryByRole("button")).not.toBeInTheDocument();
		act(() => void jest.advanceTimersByTime(3000));
		expect(refresh).toHaveBeenCalledTimes(1);
		unmount();
		jest.useRealTimers();
		show("own");
		expect(screen.getByRole("button", { name: "Copy gift link" })).toBeInTheDocument();
	});

	it.each([
		["taken", undefined, "already open"],
		["ended", undefined, "has ended"],
		["taken", { isSaved: false, period }, "1 month of Pro is yours"],
		["ready", { isSaved: false, period: null }, "1 month of Pro is yours"],
	] as const)("shows the right result for %s", (view, result, text) => {
		show(view, { result });
		expect(screen.getByRole("heading")).toHaveTextContent(text);
	});
});
