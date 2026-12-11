/** @jest-environment jsdom */
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { roleTitles } from "@components/clipped/format";
import RecapViewer from "@components/clipped/recapViewer";
import { buildClippedRecap } from "@lib/clipped/recap";
import { createSampleClips, SAMPLE_CREATOR, SAMPLE_GAMES, SAMPLE_TIME_ZONE } from "../../support/clipped-sample";
import type { Answers, CardOf } from "@lib/clipped/types";

jest.mock("@heroui-pro/react", () => ({ Segment: () => null }), { virtual: true });
jest.mock("@heroui/react", () => {
	const Choices = jest.requireActual("react").createContext(() => undefined);
	const { useContext } = jest.requireActual("react");
	const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
	const actual = jest.requireActual("@heroui/react");
	return new Proxy(actual, {
		get: (target, name) =>
			name === "Dropdown"
				? Object.assign(Box, {
						Trigger: ({ children, "aria-label": label }: { children: ReactNode; "aria-label": string }) => <button aria-label={label}>{children}</button>,
						Popover: Box,
						Menu: ({ children, onSelectionChange, "aria-label": label }: { children: ReactNode; onSelectionChange: (keys: Set<string>) => void; "aria-label": string }) => (
							<Choices.Provider value={onSelectionChange}>
								<div role='menu' aria-label={label}>
									{children}
								</div>
							</Choices.Provider>
						),
						Item: ({ id, textValue }: { id: string; textValue: string }) => {
							const choose = useContext(Choices) as (keys: Set<string>) => void;
							return <button role='menuitemradio' aria-checked={false} aria-label={textValue} onClick={() => choose(new Set([id]))} />;
						},
						ItemIndicator: () => null,
					})
				: target[name],
	});
});

const recap = { ...buildClippedRecap({ clips: createSampleClips(2026), creator: SAMPLE_CREATOR, timeZone: SAMPLE_TIME_ZONE, year: 2026, games: SAMPLE_GAMES }), avatars: {} };
const { roles } = recap.cards.find((item): item is CardOf<"roles"> => item.id === "roles")!;
const shooter = roles.find((role) => role.key === "sharpshooter")!;
const open = (account?: { votes: Answers | null; save: (votes: Answers) => Promise<Answers | null> }) => render(<RecapViewer recap={recap} resolveClip={async () => null} account={account} home='/' years={[{ year: 2026, href: "/" }]} />);
const heading = () => screen.getAllByRole("heading", { level: 2 })[0].textContent;
const press = (name: string | RegExp) => act(async () => void fireEvent.click(screen.getAllByRole("button", { name }).at(-1)!));
const vote = () => act(async () => void fireEvent.click(within(screen.getByRole("menu", { name: "Usually gets the most views per clip" })).getByRole("menuitemradio", { name: shooter.names[0] })));

beforeEach(() => {
	localStorage.clear();
	sessionStorage.clear();
	window.location.hash = "#roles";
	window.matchMedia = jest.fn().mockReturnValue({ matches: true, addEventListener: jest.fn(), removeEventListener: jest.fn() });
	global.ResizeObserver = class {
		observe() {}
		unobserve() {}
		disconnect() {}
	} as unknown as typeof ResizeObserver;
	// Chromium returns a promise here. An effect that passes it on breaks the page.
	Element.prototype.scrollTo = jest.fn(() => Promise.resolve()) as unknown as typeof Element.prototype.scrollTo;
});

describe("Clipped awards", () => {
	it("locks in votes once, after a confirmation, and keeps them for the next visit", async () => {
		const { unmount } = open();
		await vote();
		await press("Lock in");
		expect(screen.getByText(/You voted on 1 of 8 awards/)).toBeTruthy();
		await press("Keep voting");
		expect(screen.getByText("1 of 8 voted")).toBeTruthy();
		await press("Lock in");
		await press("Lock in");
		expect(heading()).toBe("It's a Match");
		await press("Sharpshooter");
		expect(within(screen.getByText("You knew it").closest("li")!).getByText(shooter.names[0])).toBeTruthy();
		await press("Your Winners");
		expect(heading()).toBe("You got 1 of 1 right");
		unmount();
		window.location.hash = "#roles";
		open();
		expect(heading()).toBe("Your votes are locked in");
		expect(screen.queryByRole("menu")).toBeNull();
	});

	it("asks before going on to the cards that name the winners", async () => {
		open();
		await press("Next card");
		expect(screen.getByText("Skip voting?")).toBeTruthy();
		expect(heading()).toBe("Who wins your awards?");
		await press("Skip voting");
		expect(heading()).toBe("It's a Match");
	});

	it("shows every award in the timeline from the start, closed until the votes are in", async () => {
		open();
		const steps = () => within(screen.getByRole("navigation", { name: "Recap timeline" })).getAllByRole("button");
		const closed = () => steps().filter((step) => step.getAttribute("aria-label")?.endsWith("opens after your vote"));
		const { length } = steps();
		expect(closed()).toHaveLength(roles.length + 1);
		for (const step of closed()) expect(step).toHaveProperty("disabled", true);
		await press("Credits");
		await press("Keep voting");
		await press("Skip voting");
		await press("Skip voting");
		expect(closed()).toHaveLength(0);
		expect(steps()).toHaveLength(length);
	});

	it("keeps unfinished votes while looking at an earlier card", async () => {
		open();
		await vote();
		await press("Previous card");
		await press("Next card");
		expect(screen.getByText("1 of 8 voted")).toBeTruthy();
	});

	it("gives every award its own page with a ranking, and the result after the last one", async () => {
		open();
		await press("Skip voting");
		await press("Skip voting");
		for (const role of roles) {
			expect(heading()).toBe(roleTitles[role.key]);
			expect(screen.queryAllByRole("listitem")).toHaveLength(role.ranking.length > 1 ? role.ranking.length : 0);
			await press("Next card");
		}
		expect(heading()).toBe("The viewers who made your year");
	});

	it("goes back and on with taps like in a story, but not while the vote is open", async () => {
		open();
		const tap = (clientX: number) =>
			act(async () => {
				const target = screen.getAllByRole("heading", { level: 2 })[0];
				fireEvent.touchStart(target, { touches: [{ clientX, clientY: 300 }] });
				fireEvent.touchEnd(target, { changedTouches: [{ clientX, clientY: 300 }] });
			});
		jest.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ left: 0, width: 390 } as DOMRect);
		await tap(300);
		expect(screen.queryByText("Skip voting?")).toBeNull();
		await press("Skip voting");
		await press("Skip voting");
		await tap(300);
		expect(heading()).toBe("Main Character");
		await tap(40);
		expect(heading()).toBe("It's a Match");
		jest.restoreAllMocks();
	});

	it("leads a link to an award to the open vote", () => {
		window.location.hash = "#award-sharpshooter";
		open();
		expect(heading()).toBe("Who wins your awards?");
	});

	it("keeps open votes after a reload, until they are locked in", async () => {
		sessionStorage.setItem(`clipped-draft:${recap.creator.id}:${recap.year}`, JSON.stringify({ sharpshooter: shooter.names[0], rookie: "someone who is not nominated" }));
		open({ votes: null, save: jest.fn(async (votes: Answers) => votes) });
		expect(await screen.findByText(/^1 of \d+ voted$/)).toBeTruthy();
	});

	it("saves the creator's votes in their account instead of the browser", async () => {
		const save = jest.fn(async (votes: Answers) => votes);
		open({ votes: null, save });
		await vote();
		await press("Lock in");
		await press("Lock in");
		expect(save).toHaveBeenCalledWith({ sharpshooter: shooter.names[0] });
		expect(heading()).toBe("It's a Match");
		expect(localStorage).toHaveLength(0);
	});

	it("opens on another device with the votes already locked in, whatever that browser remembers", () => {
		localStorage.setItem(`clipped-answers:${recap.creator.id}:2026`, JSON.stringify({ rookie: "someone" }));
		open({ votes: { sharpshooter: shooter.names[0] }, save: jest.fn() });
		expect(heading()).toBe("Your votes are locked in");
		expect(screen.getByText(`You voted on 1 of ${roles.length} awards.`)).toBeTruthy();
	});

	it("keeps the vote open when saving fails, and tries again", async () => {
		const save = jest
			.fn()
			.mockRejectedValueOnce(new Error("offline"))
			.mockResolvedValueOnce(null)
			.mockImplementation(async (votes: Answers) => votes);
		open({ votes: null, save });
		await vote();
		await press("Lock in");
		for (let attempt = 0; attempt < 2; attempt++) {
			await press("Lock in");
			expect(screen.getByRole("alert").textContent).toBe("That didn't save. Try again or reload the page, your votes will still be here.");
			expect(heading()).toBe("Who wins your awards?");
		}
		await press("Lock in");
		expect(heading()).toBe("It's a Match");
	});
});
