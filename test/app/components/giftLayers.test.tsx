/** @jest-environment jsdom */
import { render } from "@testing-library/react";
import { useReducedMotion } from "motion/react";
import GiftLayers from "@components/gift/giftLayers";
import fireplace from "@components/gift/scenes/christmas-fireplace.json";

jest.mock("motion/react", () => ({ useReducedMotion: jest.fn(() => false) }));

const scene = fireplace as unknown as Parameters<typeof GiftLayers>[0]["scene"];
const cancel = jest.fn();
const animate = jest.fn((..._: unknown[]) => ({ cancel }));

describe("gift layers", () => {
	beforeEach(() => {
		jest.clearAllMocks();
		Object.assign(HTMLElement.prototype, { animate });
	});

	it("moves every part, and stops when the scene is gone", () => {
		const { container, unmount } = render(<GiftLayers scene={scene} />);
		const parts = container.querySelectorAll("[data-move]");
		expect(parts.length).toBeGreaterThan(80);
		expect(animate).toHaveBeenCalledTimes(parts.length);
		for (const [frames, timing] of animate.mock.calls) {
			expect(scene.moves).toContain(frames);
			expect(timing).toMatchObject({ iterations: Infinity, duration: expect.any(Number) });
		}
		unmount();
		expect(cancel).toHaveBeenCalledTimes(parts.length);
	});

	it("stands still for people who don't want movement", () => {
		jest.mocked(useReducedMotion).mockReturnValue(true);
		render(<GiftLayers scene={scene} />);
		expect(animate).not.toHaveBeenCalled();
	});
});
