/** @jest-environment jsdom */
import { render, screen, within } from "@testing-library/react";
import AdminAutopostStats from "@/app/components/adminAutopostStats";
import type { AutopostHealth } from "@/server/autopost/health";
import health from "../../../grafana/mcp-health-sample.json";

const sample = health.autopost as unknown as AutopostHealth;

test("shows the queue, results and platforms of the automations", () => {
	render(<AdminAutopostStats stats={sample} />);
	const section = screen.getByRole("region", { name: "Automations" });
	expect(within(section).getByText("3 of 5")).toBeInTheDocument();
	expect(within(section).getByText("2 min")).toBeInTheDocument();
	expect(within(section).getByText(/clip_unavailable \(1\)/)).toBeInTheDocument();
	expect(within(section).getByText("Discord")).toBeInTheDocument();
	expect(within(section).getByText(/Render workers connected: 1, rendering 1 of up to 4 clips/)).toBeInTheDocument();
	expect(screen.queryByRole("status")).not.toBeInTheDocument();
});

test("does not mention render workers when none is connected", () => {
	render(<AdminAutopostStats stats={{ ...sample, workers: { connected: 0, capacity: 0, active: 0, succeeded: 0, failed: 0 } }} />);
	expect(screen.queryByText(/Render workers/)).not.toBeInTheDocument();
});

test("points out interrupted posts and a used-up YouTube limit", () => {
	render(<AdminAutopostStats stats={{ ...sample, queue: { ...sample.queue, stalled: 2 }, youtube: { postedToday: 100, quotaPaused: 7 } }} />);
	expect(screen.getAllByRole("status").map((status) => status.textContent)).toEqual(["Interrupted posts waiting for recovery: 2", "YouTube daily limit reached. Uploads waiting for the reset: 7"]);
});
