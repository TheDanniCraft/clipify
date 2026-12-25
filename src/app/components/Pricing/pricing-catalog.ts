import { FrequencyEnum, TiersEnum, type Tier } from "./pricing-types";
import type { PricingFeatures } from "./pricing-comparison-types";

export const frequencies = [
	{ key: FrequencyEnum.Yearly, label: "Pay Yearly", priceSuffix: "per year" },
	{ key: FrequencyEnum.Monthly, label: "Pay Monthly", priceSuffix: "per month" },
];

export const tiers: Tier[] = [
	{
		key: TiersEnum.Free,
		title: "Free",
		price: "Free",
		featured: false,
		mostPopular: false,
		description: "Everything you need to get your clips on stream and online.",
		summaryFeatures: ["Unlimited Twitch clips", "Clip exports and reusable layouts", "One overlay and one 50-clip playlist", "One branded gallery and a Creator Page", "Basic website Clip Player", "Manual Runner with unlimited hours"],
		features: [
			"Unlimited clips",
			"Original, Desktop and Mobile clip exports",
			"Reusable clip layouts and shared brand styling",
			"Automatic Discord post of your best clip after every stream",
			"One overlay",
			"One playlist (up to 50 clips)",
			"One branded clip gallery (up to 50 live clips)",
			"Shareable Creator Page for your Twitch clips",
			"Playlist overlay type",
			"Manual playlist curation",
			"Plug & Play setup",
			"Random playback mode",
			"Basic clip filtering",
			"Keeps your stream entertained",
			"Basic clip player for embedding in websites",
			"AI assistant access (MCP)",
			"Manual Runner broadcasting with unlimited hours",
		],
		buttonText: "Start for Free",
	},
	{
		key: TiersEnum.Pro,
		title: "Pro",
		description: "Advanced control, customization, and insights for serious creators.",
		mostPopular: true,
		price: {
			[FrequencyEnum.Yearly]: "Unavailable",
			[FrequencyEnum.Monthly]: "Unavailable",
		},
		discountedPrice: {
			[FrequencyEnum.Monthly]: "1 EUR",
			[FrequencyEnum.Yearly]: "10 EUR",
		},
		featured: false,
		summaryFeatures: ["Unlimited overlays, playlists, and galleries", "Advanced filters and playback modes", "Theme Studio and website customization", "Remote controls, chat, and channel points", "Editors and managers", "Creator analytics and advanced Runner"],
		personalNote: "Your subscription directly supports an independent developer building Clipify.",
		features: [
			"Everything in Free",
			"Advanced Runner broadcasting: scheduling, multiple destinations and broadcasts, custom standby screens, and watermark removal",
			"Multiple overlays",
			"Up to 10 automatic clip posts per stream, sent with priority",
			"Clip exports and automatic posts in 60 fps",
			"Unlimited playlists and playlist clips",
			"Unlimited clip galleries",
			"Advanced gallery filters and up to 100 live clips",
			"Saved gallery themes and runtime styling",
			"Creator Page analytics",
			"Creator analytics CSV export",
			"Creator Page social preview customization",
			"Playlist imports with advanced filters",
			"Append or replace behavior on playlist import",
			"Channel points integration",
			"Control your overlay via chat",
			"Community page shoutout",
			"Remote control panel for live playback control",
			"Add editors and managers to help run your overlays",
			"Advanced clip filtering",
			"Additional playback modes: Top and Smart Shuffle",
			"Theme Studio",
			"Clip export watermark removal",
			"Advanced clip player for embedding in websites",
			"Priority support",
			"Access to beta and upcoming features",
			"Support an independent developer",
		],
		buttonText: "Get Pro",
	},
];

export const runnerIncluded = {
	title: "Self-hosted Runner",
	description: "Broadcast clips from your computer or play them automatically when your live feed goes offline.",
	availability: "Included with Free and Pro",
};

const featureOrder = ["Overlays and playlists", "Clips and playback", "Customization and support", "Collaboration and live control", "Websites and galleries", "Creator Page and analytics", "Runner and broadcasting"];

export const pricingFeatures: PricingFeatures = [
	{
		title: "Runner and broadcasting",
		items: [
			{ title: "Self-hosted Runner", tiers: { free: true, pro: true }, helpText: "Keep your computer online while broadcasting." },
			{ title: "Streaming hours", tiers: { free: "Unlimited", pro: "Unlimited" }, helpText: "Broadcast without a monthly time limit." },
			{ title: "Registered devices", tiers: { free: "Unlimited", pro: "Unlimited" }, helpText: "Register your own computers and choose which device hosts each broadcast." },
			{ title: "Active broadcasts", tiers: { free: "1", pro: "Unlimited" }, helpText: "Free supports one active broadcast across your devices. Pro supports independent broadcasts, subject to your hardware and connection." },
			{ title: "Destinations per broadcast", tiers: { free: "1", pro: "Multiple" }, helpText: "Send directly from your computer to YouTube, Twitch, or custom RTMP destinations. Each destination uses additional upload bandwidth." },
			{ title: "Manual playback and live fallback", tiers: { free: true, pro: true }, helpText: "Start broadcasts manually or play clips when your live input is offline. Clipify branding applies only to generated content on Free." },
			{ title: "Scheduled broadcasts", tiers: { free: false, pro: true }, helpText: "Schedule playback across days in your timezone. Your Runner must stay online; scheduled stops finish the current clip." },
			{ title: "Custom standby screen", tiers: { free: false, pro: true }, helpText: "Customize the standby background, logo, message, and next broadcast time." },
			{ title: "Runner watermark removal", tiers: { free: false, pro: true }, helpText: "Free generated content includes Clipify attribution. Pro removes it; your normal live feed has no Runner watermark." },
		],
	},
	{
		title: "Clips and playback",
		items: [
			{ title: "Manual clip exports", tiers: { free: true, pro: true }, helpText: "Download original clips or export Desktop and Mobile compositions from reusable layouts." },
			{ title: "Clip export branding", tiers: { free: "Included", pro: "Optional" }, helpText: "Free Desktop and Mobile exports include a small Clipify watermark. Pro lets you remove it. Original downloads stay untouched." },
			{ title: "Automatic clip posts per stream", tiers: { free: "1", pro: "Up to 10" }, helpText: "Automations post your best clips to your Discord server after every stream. Free posts carry a small Clipify watermark." },
			{ title: "Priority for automatic posts", tiers: { free: false, pro: true }, helpText: "When many clips are waiting, Pro posts go out ahead of recent Free posts." },
			{ title: "Video frame rate", tiers: { free: "30 fps", pro: "60 fps" }, helpText: "Applies to edited clip exports and automatic posts. Pro keeps the smooth motion of 60 fps clips. Original downloads always stay untouched." },
			{ title: "Twitch clips", tiers: { free: "Unlimited", pro: "Unlimited" }, helpText: "Import and use your available Twitch clips throughout Clipify." },
			{ title: "Playback modes", tiers: { free: "Random", pro: "Random, Top, and Smart Shuffle" }, helpText: "Choose how Clipify selects the next clip. Pro adds ranking and repeat-aware playback." },
			{ title: "Clip filtering", tiers: { free: "Essential filters", pro: "Advanced filters" }, helpText: "Advanced filters include creator, category, duration, title, views, and date controls where supported." },
			{ title: "Channel points integration", tiers: { free: false, pro: true }, helpText: "Let viewers add clips to your Viewer Queue by redeeming a Twitch channel points reward." },
		],
	},
	{
		title: "Overlays and playlists",
		items: [
			{ title: "Overlays", tiers: { free: "1", pro: "Unlimited" }, helpText: "Create separate player configurations for different scenes, channels, or workflows." },
			{ title: "Playlists", tiers: { free: "1", pro: "Unlimited" }, helpText: "Curate reusable clip collections and control their playback order." },
			{ title: "Clips per playlist", tiers: { free: "Up to 50", pro: "Unlimited" }, helpText: "The maximum number of clips that can be stored in an individual playlist." },
			{ title: "On-demand playlist imports", tiers: { free: false, pro: true }, helpText: "Create or refresh a playlist in one action from a selected streamer and filters such as date, category, creator, and views." },
			{ title: "Append or replace imports", tiers: { free: false, pro: true }, helpText: "Choose whether a requested import adds to the current playlist or replaces its contents." },
		],
	},
	{
		title: "Websites and galleries",
		items: [
			{ title: "Clip Player", tiers: { free: "Basic", pro: "Advanced" }, helpText: "Embed a Clipify-powered player on another website using an iframe or Clipify Elements." },
			{ title: "Clip galleries", tiers: { free: "1", pro: "Unlimited" }, helpText: "Publish responsive collections of clips that visitors can browse and play on your website." },
			{ title: "Gallery clip limit", tiers: { free: "Up to 50", pro: "Up to 100 live results" }, helpText: "The maximum number of clips resolved for a gallery, depending on its curated or live source." },
			{ title: "Curated and live galleries", tiers: { free: true, pro: true }, helpText: "Use a hand-picked playlist or automatically resolve newest and most-viewed clips." },
			{ title: "Advanced gallery filters", tiers: { free: false, pro: true }, helpText: "Refine live galleries by dates, categories, creators, views, duration, and titles." },
			{ title: "Clipify Elements", tiers: { free: true, pro: true }, helpText: "Install Clipify's custom elements once and place responsive players or galleries anywhere on a website." },
			{ title: "Gallery themes and runtime styling", tiers: { free: false, pro: true }, helpText: "Save gallery colors and surfaces, then apply supported styling variables from the host website." },
			{
				title: "Gallery attribution",
				tiers: { free: "Included", pro: "Optional" },
				helpText: 'Free galleries include a small "Made with Clipify" banner. With Pro, you can choose whether to show it.',
			},
		],
	},
	{
		title: "Creator Page and analytics",
		items: [
			{ title: "Shareable Creator Page", tiers: { free: true, pro: true }, helpText: "Share one public Clipify profile where viewers can discover and browse your clips." },
			{ title: "Search and Clipify discovery controls", tiers: { free: true, pro: true }, helpText: "Control whether your Creator Page can appear in search engines and Clipify discovery surfaces." },
			{ title: "Creator Page analytics", tiers: { free: false, pro: true }, helpText: "See visits, pageviews, engagement metrics, and trends for your Creator Page." },
			{ title: "Acquisition, location, and technology breakdowns", tiers: { free: false, pro: true }, helpText: "Understand where visitors came from and which countries, devices, browsers, and operating systems they use." },
			{ title: "Analytics CSV export", tiers: { free: false, pro: true }, helpText: "Download Creator Page performance and breakdown data for reporting or further analysis." },
			{ title: "Social preview customization", tiers: { free: false, pro: true }, helpText: "Customize how your Creator Page appears when its link is shared on supported social platforms." },
		],
	},
	{
		title: "Collaboration and live control",
		items: [
			{ title: "AI assistant access (MCP)", tiers: { free: true, pro: true }, helpText: "Connect compatible AI assistants or custom clients to manage approved creators, overlays and playlists. Your existing permissions and creator plan limits apply to every request." },
			{ title: "Remote Control Panel", tiers: { free: false, pro: true }, helpText: "Control live playback from a phone, tablet, or second monitor without switching OBS scenes." },
			{ title: "Chat commands", tiers: { free: false, pro: true }, helpText: "Use configured Twitch chat commands to control playback while live." },
			{ title: "Editors and managers", tiers: { free: false, pro: true }, helpText: "Grant trusted collaborators access to help manage your Clipify setup without sharing your account." },
		],
	},
	{
		title: "Customization and support",
		items: [
			{ title: "Account brand styling", tiers: { free: true, pro: true }, helpText: "Share widget colors, corners and fonts across your overlays and clip layouts." },
			{ title: "Theme Studio", tiers: { free: false, pro: true }, helpText: "Arrange overlay widgets and customize video effects, timers and progress elements." },
			{ title: "Priority support", tiers: { free: false, pro: true }, helpText: "Pro support requests are prioritized when you need help with Clipify." },
			{ title: "Beta and upcoming features", tiers: { free: false, pro: true }, helpText: "Get access to selected beta capabilities and upcoming Pro features as they become available." },
		],
	},
].sort((left, right) => featureOrder.indexOf(left.title) - featureOrder.indexOf(right.title));
