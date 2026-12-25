import { render, screen, within } from "@testing-library/react";

jest.mock("@components/LandingPage/basicNavbar", () => ({ __esModule: true, default: () => null }));
jest.mock("@components/LandingPage/communityTeaser", () => ({ __esModule: true, default: () => null }));
jest.mock("@components/LandingPage/productImage", () => ({ __esModule: true, default: () => null }));
jest.mock("@components/footer", () => ({ __esModule: true, default: () => null }));
jest.mock("@components/DemoPlayer", () => ({ __esModule: true, default: () => null }));
jest.mock("@components/countdownTimer", () => ({ __esModule: true, default: () => <span>Countdown</span> }));
jest.mock("@components/floatingBanner", () => ({
	__esModule: true,
	default: ({ title, text, icon, cta }: Record<string, React.ReactNode>) => (
		<aside>
			{[icon, title, text, cta].map((part, index) => (
				<div key={index}>{part}</div>
			))}
		</aside>
	),
}));
jest.mock("@components/Pricing", () => ({ __esModule: true, default: ({ campaign }: { campaign: { slug: string } | null }) => <div>Plans with {campaign?.slug ?? "no campaign"}</div> }));
jest.mock("@actions/community", () => ({ getPublicCommunityTeaserAction: async () => null }));

import HomePageClient from "@/app/HomePageClient";

const campaign = { slug: "spring", title: "Spring sale", text: "Half price.", buttonLabel: "Get Pro", icon: "🌷", endAt: "2027-04-01T00:00:00Z", code: "SPRING50", href: "/redeem?code=SPRING50", isAboutGifts: false, discount: null };

describe("campaigns on the landing page", () => {
	it("shows a coupon campaign in the banner and above the plans", async () => {
		render(<HomePageClient banner={campaign} campaign={campaign} pricing={{} as never} />);
		const banner = await screen.findByRole("complementary");
		expect(within(banner).getByText("Spring sale")).toBeInTheDocument();
		expect(within(banner).getByRole("link", { name: "Get Pro" })).toHaveAttribute("href", "/redeem?code=SPRING50");
		expect(screen.getByRole("heading", { name: "Spring sale" })).toBeInTheDocument();
		expect(screen.getByText("SPRING50")).toBeInTheDocument();
		expect(screen.getByText("Countdown")).toBeInTheDocument();
		expect(screen.getByText("Plans with spring")).toBeInTheDocument();
	});

	it("is the normal page without a campaign", async () => {
		render(<HomePageClient banner={null} campaign={null} pricing={{} as never} />);
		expect(await screen.findByText("Plans with no campaign")).toBeInTheDocument();
		expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
	});
});
