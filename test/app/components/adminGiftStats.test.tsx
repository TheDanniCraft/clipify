import { render, screen } from "@testing-library/react";
import AdminGiftStats from "@components/adminGiftStats";

it("shows how many gifts exist and how many were opened", () => {
	render(<AdminGiftStats stats={{ links: { total: 41, active: 12, unopened: 7 }, opened: { total: 98, last24h: 23, saved: 5, withCard: 2 }, byKind: { free: { links: 9, opened: 4 }, bought: { links: 3, opened: 1 }, admin: { links: 6, opened: 93 } } }} />);
	expect(screen.getByText("Gift links", { selector: "p" }).nextSibling).toHaveTextContent("41");
	expect(screen.getByText("Times opened").nextSibling).toHaveTextContent("98");
	expect(screen.getByText(/93 through 6 admin links/)).toBeInTheDocument();
	expect(screen.getByRole("link", { name: "Gift links" })).toHaveAttribute("href", "/admin/gifts");
});
