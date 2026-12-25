import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

const getOwn = jest.fn();
const buy = jest.fn();
const redeem = jest.fn();
const renew = jest.fn();
const open = jest.fn();
const startCard = jest.fn();
const refresh = jest.fn();
jest.mock("@components/gift/giftLayers", () => () => null);
jest.mock("@actions/gifts", () => ({ getOwnGifts: () => getOwn(), createFreeGift: (...args: unknown[]) => redeem(...args), buyGift: (...args: unknown[]) => buy(...args), renewGiftLink: (code: string) => renew(code), openGiftAction: (code: string) => open(code), startCardGift: (code: string) => startCard(code) }));
jest.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

import { giftSaving } from "@lib/gifts";
import { themeById } from "@lib/giftThemes";
import GiftButton from "@components/gift/giftButton";
import GiftPayment from "@components/gift/giftPayment";
import GiftsPanel from "@/app/dashboard/settings/gifts-panel";
import OpenGift, { type GiftResult, type GiftView } from "@components/gift/openGift";

const themes = ["christmas", "christmas-fireplace", "classic"];
const url = "https://clipify.us/gift/ABCD-EFGH-JKMN";
const period = { startsAt: "2026-12-25T10:00:00Z", endsAt: "2027-01-25T10:00:00Z" };
const present = { code: "ABCD-EFGH-JKMN", url, months: 1, message: "", theme: "christmas", isClaimed: false };
const freeGift = { id: "grant-1", months: 1 };
const options = [
	{ months: 1, formatted: "€2.99", regular: null, savings: 0 },
	{ months: 3, formatted: "€7.49", regular: "€8.97", savings: 16 },
	{ months: 12, formatted: "€29.99", regular: "€35.88", savings: 16 },
];
const writeText = jest.fn();
/** Packing takes a moment before the link appears. */
const packed = { timeout: 4000 };

beforeEach(() => {
	jest.resetAllMocks();
	window.scrollTo = jest.fn();
	writeText.mockResolvedValue(undefined);
	Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
	open.mockResolvedValue({ ok: true, period });
});

describe("giving Pro", () => {
	const openDialog = async (own: unknown, name: string) => {
		getOwn.mockResolvedValue({ free: [], gifts: [], options: [], themes, ...(own as object) });
		render(<GiftButton />);
		fireEvent.click(await screen.findByRole("button", { name }));
	};

	it("stays hidden with nothing to give", async () => {
		getOwn.mockResolvedValue({ free: [], gifts: [], options: [], themes });
		const { container } = render(<GiftButton />);
		await waitFor(() => expect(getOwn).toHaveBeenCalled());
		expect(container).toBeEmptyDOMElement();
	});

	const next = () => fireEvent.click(screen.getByRole("button", { name: "Continue" }));
	/** Adds the card, the lid and the ribbon without dragging. */
	const packAll = async () => {
		if (!screen.queryByRole("button", { name: "Pack it" })) next();
		fireEvent.click(screen.getByRole("button", { name: "Pack it" }));
		for (const title of ["Put the card in", "Close the box", "Tie the ribbon"]) {
			expect(await screen.findByText(title)).toBeInTheDocument();
			expect(redeem.mock.calls.filter(([id]) => id === "grant-1")).toHaveLength(packedGifts);
			fireEvent.click(screen.getByRole("button", { name: "Do it for me" }));
		}
		packedGifts++;
		expect(screen.getByText("Your gift is packed")).toBeInTheDocument();
		expect(screen.queryByRole("button", { name: "Do it for me" })).not.toBeInTheDocument();
	};
	let packedGifts = 0;
	beforeEach(() => {
		packedGifts = 0;
	});

	it("packs a free gift piece by piece, and only the ribbon creates the link", async () => {
		redeem.mockResolvedValueOnce(null).mockResolvedValueOnce({ ...present, message: "For you" });
		await openDialog({ free: [freeGift] }, "Gift now");
		expect(screen.getByText("You have a free gift")).toBeInTheDocument();
		expect(screen.getByText(/^Merry Christmas! Give 1 month/)).toBeInTheDocument();
		next();
		fireEvent.change(screen.getByPlaceholderText("Enjoy the holidays!"), { target: { value: "For you" } });
		await packAll();
		expect(await screen.findByRole("alert", undefined, packed)).toHaveTextContent("wasn't packed");
		expect(screen.getByPlaceholderText("Enjoy the holidays!")).toHaveValue("For you");
		await packAll();
		expect(await screen.findByText("Your gift is ready to send", undefined, packed)).toBeInTheDocument();
		expect(redeem).toHaveBeenLastCalledWith("grant-1", "christmas", "For you");
		expect(screen.getByText("For you").tagName).toBe("BLOCKQUOTE");
		expect(screen.queryByPlaceholderText("Enjoy the holidays!")).not.toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: "Copy gift link" }));
		expect(await screen.findByRole("button", { name: "Copied" })).toBeInTheDocument();
		expect(writeText).toHaveBeenCalledWith(url);
		expect(screen.getByText("All your gifts").closest("a")).toHaveAttribute("href", "/dashboard/settings?tab=gifts");
	}, 15_000);

	it("goes back before the ribbon is tied, and offers every theme of the campaign", async () => {
		redeem.mockResolvedValue({ ...present, theme: "christmas-fireplace" });
		await openDialog({ free: [freeGift, { ...freeGift, id: "grant-2" }] }, "Gift now");
		expect(screen.getByText("You have 2 free gifts")).toBeInTheDocument();
		next();
		fireEvent.click(screen.getByRole("button", { name: "Pack it" }));
		await screen.findByText("Put the card in");
		// The page behind the packing scene has a Back button too, but it can't be used now.
		const [leave, behind] = screen.getAllByRole("button", { name: "Back" });
		expect(behind!.closest("[inert]")).not.toBeNull();
		fireEvent.click(leave!);
		expect(screen.queryByText("Put the card in")).not.toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: "Back" }));
		for (const name of ["Snowy village", "Fireplace", "Classic"]) expect(screen.getByText(name)).toBeInTheDocument();
		expect(screen.queryByText("Valentine's Day")).not.toBeInTheDocument();
		await packAll();
		fireEvent.click(await screen.findByText("Give another free gift", undefined, packed));
		expect(redeem).toHaveBeenCalledWith("grant-1", "christmas", "");
		expect(screen.getByText("You have a free gift")).toBeInTheDocument();
	}, 15_000);

	it("sells gifts in the words of the chosen theme, and shows what a longer one saves", async () => {
		buy.mockResolvedValue({ ok: false });
		await openDialog({ options, themes: ["valentine", "classic"] }, "Gift now");
		expect(screen.getByText("Give your +1 Clipify Pro")).toBeInTheDocument();
		expect(screen.getAllByText(/ off$/)).toHaveLength(2);
		expect(screen.getByText("2 months off")).toBeInTheDocument();
		expect(screen.getByText("2 weeks off")).toBeInTheDocument();
		expect(giftSaving({ months: 3, savings: 10 })).toBe("Save 10%");
		expect(screen.getByText("€35.88").tagName).toBe("S");
		expect(giftSaving({ months: 1, savings: 0 })).toBeNull();
		next();
		expect(screen.getByText("Choose the look")).toBeInTheDocument();
		next();
		expect(screen.getByText(/^After paying, you pack the gift/)).toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: "Pay €7.49" }));
		expect(await screen.findByRole("alert")).toBeInTheDocument();
		expect(buy).toHaveBeenLastCalledWith(3, "valentine", "");
	});

	it("has nothing to choose with only one theme", async () => {
		await openDialog({ free: [freeGift], themes: ["classic"] }, "Gift now");
		expect(screen.queryByText("Theme")).not.toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Pack it" })).toBeInTheDocument();
		expect(screen.queryByText(/Merry Christmas/)).not.toBeInTheDocument();
	});

	it("opens directly from its own address, once", async () => {
		window.history.replaceState(null, "", "/dashboard?gift=1&tab=x");
		getOwn.mockResolvedValue({ free: [freeGift], gifts: [], options: [], themes });
		render(<GiftButton />);
		expect(await screen.findByText("You have a free gift")).toBeInTheDocument();
		expect(window.location.search).toBe("?tab=x");
		window.history.replaceState(null, "", "/");
	});

	it("helps when the browser blocks copying", async () => {
		writeText.mockRejectedValue(new Error("denied"));
		redeem.mockResolvedValue(present);
		await openDialog({ free: [freeGift] }, "Gift now");
		await packAll();
		fireEvent.click(await screen.findByRole("button", { name: "Copy gift link" }, packed));
		expect(await screen.findByRole("alert")).toHaveTextContent("Select the link above");
	});

	it("shows the price of three months first and explains a failed checkout", async () => {
		buy.mockResolvedValue({ ok: false });
		await openDialog({ gifts: [], options }, "Gift now");
		expect(screen.getByText("€7.49")).toBeInTheDocument();
		next();
		next();
		fireEvent.click(screen.getByRole("button", { name: "Pay €7.49" }));
		expect(await screen.findByRole("alert")).toHaveTextContent("didn't open");
		expect(buy).toHaveBeenCalledWith(3, "christmas", "");
	});

	it("switches between the free gift and buying one", async () => {
		await openDialog({ free: [freeGift], options }, "Gift now");
		fireEvent.click(screen.getByRole("button", { name: "Gift more Pro" }));
		expect(screen.getByText("12 months")).toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: "Use your free gift" }));
		expect(screen.getByText("You have a free gift")).toBeInTheDocument();
	});
});

describe("the gifts in the settings", () => {
	const show = (own: object) => {
		getOwn.mockResolvedValue({ free: [], gifts: [], options: [], themes, ...own });
		render(
			<>
				<GiftButton />
				<GiftsPanel />
			</>,
		);
	};

	it("lists every gift, and packs the chosen free one in the gift window", async () => {
		show({ free: [freeGift, { id: "grant-2", months: 3 }], gifts: [present, { ...present, code: "B", url: `${url}2`, isClaimed: true }], options });
		expect(await screen.findAllByText("Free, not packed yet")).toHaveLength(2);
		expect(screen.getByText("Not claimed yet")).toBeInTheDocument();
		expect(screen.getByText("Claimed")).toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
		await waitFor(() => expect(writeText).toHaveBeenCalledWith(url));
		expect(screen.getAllByRole("button", { name: "Gift now" })).toHaveLength(2);
		fireEvent.click(screen.getAllByRole("button", { name: "Pack it" })[1]!);
		expect(screen.getByText(/Give 3 months of Clipify Pro/)).toBeInTheDocument();
		getOwn.mockResolvedValue({ free: [], gifts: [], options: [], themes });
		act(() => void window.dispatchEvent(new Event("clipify:gifts-changed")));
		expect(await screen.findByText(/^No gifts yet/)).toBeInTheDocument();
	});

	it("replaces a link only after asking", async () => {
		renew.mockResolvedValueOnce(null).mockResolvedValueOnce({ ...present, code: "NEW", url: `${url}-new` });
		show({ gifts: [present] });
		fireEvent.click(await screen.findByRole("button", { name: "New link" }));
		expect(screen.getByText("The old link stops working.")).toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: "Keep it" }));
		expect(renew).not.toHaveBeenCalled();
		for (const status of [/^That didn't work/, "New link is ready"]) {
			fireEvent.click(screen.getByRole("button", { name: "New link" }));
			fireEvent.click(screen.getByRole("button", { name: "Replace link" }));
			expect(await screen.findByText(status)).toBeInTheDocument();
		}
		expect(renew).toHaveBeenLastCalledWith(present.code);
		fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
		await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(`${url}-new`));
		expect(screen.queryByRole("button", { name: "Gift now" })).not.toBeInTheDocument();
	});

	it("offers to try again when the gifts didn't load", async () => {
		getOwn.mockRejectedValue(new Error("offline"));
		render(<GiftsPanel />);
		expect(await screen.findByRole("alert")).toBeInTheDocument();
		getOwn.mockResolvedValue({ free: [], gifts: [present], options: [], themes });
		fireEvent.click(screen.getByRole("button", { name: "Try again" }));
		expect(await screen.findByText("Not claimed yet")).toBeInTheDocument();
	});
});

describe("the gift page", () => {
	const show = (view: GiftView, { theme, ...extra }: { message?: string; startsInPreview?: boolean; startsPacking?: boolean; result?: GiftResult; renewsAt?: string; theme?: string } = {}) => render(<OpenGift code='ABCD-EFGH-JKMN' url={url} sender='Daniel' months={1} view={view} theme={themeById(theme)} {...extra} />);
	const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

	it("speaks the language of its theme", () => {
		show("ready", { theme: "valentine" });
		expect(screen.getByRole("heading")).toHaveTextContent("Daniel sent you a Valentine's present");
	});

	it("lets buyers pack their gift after paying, and shows the link once it is packed", async () => {
		window.history.replaceState(null, "", "/gift/ABCD-EFGH-JKMN?paid=1");
		show("own", { startsPacking: true });
		for (const title of ["Put the card in", "Close the box", "Tie the ribbon"]) {
			expect(screen.getByRole("heading")).toHaveTextContent(title);
			expect(screen.queryByRole("button", { name: "Copy gift link" })).not.toBeInTheDocument();
			press("Do it for me");
		}
		expect(await screen.findByRole("button", { name: "Copy gift link" }, { timeout: 4000 })).toBeInTheDocument();
		expect(screen.getByRole("heading")).toHaveTextContent("Your gift is ready to send");
		expect(window.location.search).toBe("");
		window.history.replaceState(null, "", "/");
	});

	it("waits for the payment before the buyer can pack", () => {
		jest.useFakeTimers();
		refresh.mockClear();
		render(<GiftPayment />);
		expect(screen.getByRole("heading")).toHaveTextContent("Confirming your payment");
		expect(screen.queryByTestId("ribbon")).not.toBeInTheDocument();
		expect(screen.getByRole("status")).toHaveTextContent("This only takes a moment. Afterwards you can pack your gift.");
		act(() => void jest.advanceTimersByTime(3000));
		expect(refresh).toHaveBeenCalledTimes(1);
		act(() => void jest.advanceTimersByTime(27_000));
		expect(screen.getByRole("status")).toHaveTextContent("a little longer than usual. Afterwards you can pack your gift.");
		jest.useRealTimers();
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

	it("shows the packed message and a preview that opens nothing", async () => {
		show("own", { message: "Have fun" });
		expect(screen.getByText(/You can't open your own gift/)).toBeInTheDocument();
		expect(screen.getByText("Have fun")).toBeInTheDocument();

		press("See what your friend will see");
		expect(screen.queryByRole("heading", { name: "Have fun" })).not.toBeInTheDocument();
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

	it("gives the buyer their link", () => {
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
