import { render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import LocalizedDate from "@components/localizedDate";

// A late-evening UTC instant falls on a different calendar day and hour in most other zones.
const instant = "2026-11-29T23:30:00Z";
const inZone = (timeZone?: string) => new Intl.DateTimeFormat("en-US", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", ...(timeZone ? { timeZone } : {}) }).format(new Date(instant));

it("renders the same UTC text on the server whatever zone the server runs in", () => {
	expect(renderToString(<LocalizedDate value={instant} showTime />)).toContain(inZone("UTC"));
});

it("shows the visitor's own zone once it is running in the browser", () => {
	render(<LocalizedDate value={instant} showTime data-testid='date' />);
	expect(screen.getByTestId("date")).toHaveTextContent(inZone());
	expect(screen.getByTestId("date")).toHaveAttribute("datetime", instant);
});

it("keeps an explicit saved timezone on the server and in the browser", () => {
	const expected = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tokyo", timeZoneName: "short" }).format(new Date(instant));
	expect(renderToString(<LocalizedDate value={instant} showTime timeZone='Asia/Tokyo' />)).toContain(expected);
	render(<LocalizedDate value={instant} showTime timeZone='Asia/Tokyo' data-testid='saved' />);
	expect(screen.getByTestId("saved")).toHaveTextContent(expected);
});
