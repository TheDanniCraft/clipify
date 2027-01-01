export type LegalDocumentManifestEntry = {
	id: string;
	route: string;
	title: string;
	description: string;
	version: string;
	effectiveDate: string;
	updatedDate: string;
	scope: string;
};

const initialPolicyMetadata = {
	version: "1.1.0",
	effectiveDate: "2026-09-25",
	updatedDate: "2026-09-25",
	scope: "One English document set using the EU/EEA and German legal baseline.",
} as const;

export const legalDocumentRoutes = {
	privacy: "/legal/privacy",
	cookies: "/legal/cookies",
	terms: "/legal/terms",
	privacyRequests: "/legal/privacy-requests",
	imprint: "/legal/imprint",
} as const;

export const legalDocuments: readonly LegalDocumentManifestEntry[] = [
	{ id: "privacy", route: legalDocumentRoutes.privacy, title: "Privacy Policy", description: "How Clipify collects, uses, shares, and protects personal data.", ...initialPolicyMetadata, version: "1.11.0", effectiveDate: "2026-12-31", updatedDate: "2026-12-31" },
	{ id: "cookies", route: legalDocumentRoutes.cookies, title: "Cookie Policy", description: "Which services and browser storage Clipify uses, and how you can manage optional choices.", ...initialPolicyMetadata, version: "1.4.0", effectiveDate: "2026-11-14", updatedDate: "2026-11-14" },
	{ id: "terms", route: legalDocumentRoutes.terms, title: "Terms of Service", description: "The rules that apply when you use Clipify and the self-hosted Runner.", ...initialPolicyMetadata, version: "1.3.0", effectiveDate: "2026-12-22", updatedDate: "2026-12-22" },
	{ id: "privacy-requests", route: legalDocumentRoutes.privacyRequests, title: "Privacy Requests", description: "How to exercise your privacy rights and what to expect after contacting us.", ...initialPolicyMetadata },
	{ id: "imprint", route: legalDocumentRoutes.imprint, title: "Imprint", description: "Provider and contact information for Clipify.", ...initialPolicyMetadata },
];

export type LegalDocumentSection = {
	id: string;
	title: string;
	summary: string;
	details?: readonly string[];
	items?: readonly string[];
	linkHeading?: string;
	links?: readonly { label: string; href: string }[];
};

export const privacyPolicySections: readonly LegalDocumentSection[] = [
	{
		id: "controller-and-contact",
		title: "1. Controller and contact",
		summary: "Clipify is operated by Daniel Trui, Frankenweg 12, 75438 Knittlingen, Germany. You can contact us about privacy matters at contact@clipify.us.",
		details: ["This policy applies to clipify.us, the Clipify web application, public overlays and creator pages, support interactions, and related services that refer to it. The separate Imprint contains the complete provider details."],
	},
	{
		id: "data-categories-and-sources",
		title: "2. Information we collect",
		summary: "The information we process depends on which Clipify features you use and which services you connect.",
		items: [
			"Account and Twitch data, including your Twitch user ID, login name, display name, profile image, email address, OAuth scopes and tokens, channel information, and account creation date.",
			"Clipify configuration and content, including overlays, playlists, clip references, playback rules, themes, commands, moderation queues, creator-page settings, and self-hosted Runner configuration.",
			"Twitch interaction data needed for enabled features, including clips, channel events, rewards, chat messages and commands, moderator status, and EventSub delivery metadata.",
			"Discord data if you connect a server for Automations, including the ID and name of the server and the channel you choose, the ID of a role you choose to mention, the Discord user ID of the person who added Clipify, and for each post the message ID and link, the clip, its text, the Twitch names of the viewers who created it, and the delivery status.",
			"Your Discord user ID if you link your Discord account to your Clipify account, and whether you turned off messages from the bot.",
			"YouTube data if you connect your Google account and use it for Automations, including the ID and name of your channel, access and refresh tokens, your upload settings, and for each upload the video ID and link, its title and description, and whether the upload succeeded.",
			"YouTube data if you connect your Google account for the Runner, including the ID and name of your channel, access and refresh tokens, your live streams and their stream keys, and the status, title, description, and thumbnail of the broadcast you stream to.",
			"TikTok data if you connect your account for Automations, including your TikTok ID and display name, access and refresh tokens, the posting options TikTok reports for your account, the choices you make before each post, and for each post its ID, link, caption, and status.",
			"Instagram data if you connect your account for Automations, including your Instagram account ID and user name, an access token, and for each post its ID, link, caption, and status.",
			"Billing data, including plan, subscription status, customer, checkout and subscription references from Creem and, for subscriptions started before the move to Creem, Stripe, invoices, payment status, and tax-related records. Clipify does not store complete card numbers.",
			"Communications and preferences, including support messages, newsletter subscriptions, product-update choices, feedback, privacy choices, and privacy requests.",
			"Technical and security data, including IP and network metadata, browser and device information, request and error details, timestamps, rate-limit data, audit records, and performance measurements.",
		],
		details: ["We receive this information from you, from your use of Clipify, from Twitch and other services you connect, from payment and support providers, and from public Twitch sources where a feature requires them."],
	},
	{
		id: "purposes-and-legal-bases",
		title: "3. Why we process information",
		summary: "We process personal data only for a defined purpose and with an applicable legal basis.",
		items: [
			"To create and operate your account, connect Twitch, provide overlays, process clips, post clips to the destinations you connect, apply your settings, and deliver paid features: performance of a contract or steps requested before entering one (Article 6(1)(b) GDPR).",
			"To process subscriptions, invoices, refunds, accounting, and legally required records: performance of a contract and compliance with legal obligations (Articles 6(1)(b) and 6(1)(c) GDPR).",
			"To secure Clipify, prevent abuse and fraud, diagnose backend failures, enforce our Terms, and establish or defend legal claims: our legitimate interests in operating a safe and reliable service (Article 6(1)(f) GDPR).",
			"To load optional support chat, browser performance monitoring, profiling, or Session Replay: your consent (Article 6(1)(a) GDPR), which you can withdraw for the future in Cookie preferences.",
			"To send newsletters or product updates: consent where required, or the limited existing-customer exception where legally available. Every marketing message provides an unsubscribe option.",
		],
	},
	{
		id: "account-authentication",
		title: "4. Accounts and Twitch authentication",
		summary: "Clipify accounts are created and authenticated through Twitch OAuth. We do not ask you to create a Clipify password.",
		details: [
			"Twitch provides the profile and authorization data needed to identify your account and perform the actions you approve. The requested OAuth permissions are displayed by Twitch before you authorize them. You can revoke Clipify in your Twitch connection settings, although doing so can disable connected features.",
			"We use short-lived cookies and authentication nonces to protect sign-in and active sessions. Access and refresh tokens are stored server-side and are not intentionally exposed to browser diagnostics.",
		],
	},
	{
		id: "twitch-integrations",
		title: "5. Clip, overlay, chat, and channel features",
		summary: "Clipify processes the Twitch content and channel events required to run the features you configure.",
		details: [
			"This may include retrieving and caching clips, resolving playback URLs, receiving EventSub notifications, reacting to channel-point rewards or chat commands, displaying creator information, and delivering browser-source overlays. Clipify does not claim ownership of Twitch or creator content.",
			"Public overlays, galleries, and creator pages can disclose content and profile information that you choose to publish. Review those settings before sharing a public URL.",
			"If you turn on Automations for Discord, Clipify selects clips after your stream ends, renders them as videos, and sends the video or a preview image with its title, text, and links to the Discord channel you chose. The text can contain the Twitch name of the viewer who created the clip. Posts stay in Discord until they are deleted there.",
			"To let you choose a channel and a role, Clipify reads the channels it can see and the roles that everyone may mention. Clipify does not read messages or member lists in your server. When someone uses a Clipify command, Discord sends us the command, its options, the server, details of the person who used it and, for commands on a message or a person, that message or profile. We answer with public clip information and do not store who used the command or the message. If a server follows a streamer, we store the ID of the server and the channel, the streamer, and what to post, until the server unfollows the streamer or the channel is deleted. Clips of streamers with a public creator page can be shown and followed this way; a streamer can stop this by turning off the creator page or its visibility in the settings.",
			"If you link your Discord account, Clipify uses your Discord user ID to recognize you when you use the bot, so that you can control your overlay, add clips to playlists, approve posts, and see statistics with the permissions you have on Clipify. We do not keep access to your Discord account. If clips wait for your approval after a stream, the bot can send you a direct message with their titles, preview images, and links. You can turn these messages off with the bot and remove the link in the settings at any time.",
			"If you turn on Automations for YouTube, Clipify uses YouTube API Services to read the name of your channel and upload the videos with the title, description, and visibility you set. We do not use this data for advertising and do not sell it. The Google Privacy Policy (http://www.google.com/policies/privacy) applies to YouTube. You can disconnect Google in Settings → Connections or revoke access in your Google security settings (https://security.google.com/settings/security/permissions).",
			"If you connect YouTube for the Runner, Clipify uses YouTube API Services to read the name of your channel, let you choose one of your live streams, find the matching broadcast, and change its title, description, and thumbnail when you ask for it. A connection test creates a private test broadcast and deletes it afterwards. The same rules on advertising, sale, and disconnecting apply.",
			"If you turn on Automations for TikTok, Clipify reads your display name and the posting options available to you, and sends a video with its caption and your choices only after you approve that post. You can disconnect TikTok in Automations or remove Clipify in the TikTok app.",
			"If you turn on Automations for Instagram, Clipify reads your account ID, user name, and account type, and publishes the videos with their caption as Reels, either automatically or after you approve them, as you choose. You can disconnect Instagram in Automations or remove Clipify in your Instagram settings under Website permissions, Apps and websites.",
			"TikTok and Instagram collect the finished video from Clipify. For this, the video is available at an address that cannot be guessed, for about an hour at most, and is removed as soon as the platform has it.",
		],
	},
	{
		id: "payments",
		title: "6. Payments and subscriptions",
		summary: "Creem sells paid Clipify plans as merchant of record and processes checkout and payment. Subscriptions started earlier through Stripe stay with Stripe until they end or are moved to Creem.",
		details: [
			"For a purchase through Creem, Creem is the seller of record. It handles checkout, payment, invoices, sales tax or VAT, and payment-related support for that purchase, and processes your payment data as described in its own privacy policy.",
			"Clipify receives the identifiers and status information needed to activate and administer your subscription, handle cancellations or refunds, prevent duplicate checkouts, and meet accounting duties. Payment-card details are submitted directly to Creem or Stripe and are not stored in the Clipify database.",
			"When you move an existing Stripe subscription to Creem, we use its status, price, and billing dates to calculate your offer and to end the Stripe subscription once your Creem subscription has started.",
		],
	},
	{
		id: "communications-and-support",
		title: "7. Support, service messages, and email",
		summary: "We use the contact details and messages you provide to answer requests and deliver communications you selected.",
		details: [
			"The optional live-support widget is provided through Clipify's self-hosted Chatwoot service and loads only after functionality consent. A conversation can include your message, contact details, account context, and technical information relevant to the request.",
			"Newsletter and product-update subscriptions are managed through our configured UseSend service. You can change the product-update choice in account settings or use the unsubscribe link in an email.",
			"Surveys run on our self-hosted Formbricks service and are voluntary. When you open one from your Clipify account, your answers are linked to that account so that we can understand them and add a promised thank-you, such as free Pro time.",
		],
	},
	{
		id: "security-and-consent-records",
		title: "8. Security, fraud prevention, and consent records",
		summary: "We retain proportionate authentication, rate-limit, audit, abuse-prevention, and consent evidence to protect Clipify and demonstrate your choices.",
		details: ["Security measures include access controls, encrypted transport, separated secrets, software updates, monitoring, and data minimization. No online service can guarantee absolute security, but we review safeguards according to the nature and risk of the processing.", "On a first visit, a first-party identifier is created for consent records. It does not enable optional services, which still require your choice. Its browser storage and retention are listed in the Cookie Policy."],
	},
	{
		id: "analytics-observability-and-logs",
		title: "9. Analytics, diagnostics, and logs",
		summary: "Clipify uses self-hosted, cookieless Umami statistics and operational server diagnostics to understand use, reliability, and failures.",
		details: [
			"Basic cookieless Umami statistics measure page visits, traffic sources, campaigns, browser/device types and approximate location under our legitimate interests (Article 6(1)(f) GDPR). Private dashboard IDs and sensitive URL values are removed; no Clipify account ID is sent before consent.",
			"With statistics consent, Umami also collects product events, engagement, browser performance and public-page heatmaps, and can link your session to your account. You can withdraw consent in Privacy preferences. This stops new optional collection; basic traffic statistics continue. Existing records follow the configured retention period. Umami session recording is disabled.",
			"Server logs, metrics, traces and backend errors support security and reliable operation under our legitimate interests.",
			"Sentry browser performance measurement, browser profiling, and masked Session Replay are optional and start only after measurement consent. Replay masks text and inputs and blocks media by default. Sampling means only a portion of eligible sessions is recorded. You can withdraw measurement consent at any time.",
		],
	},
	{
		id: "cookies-and-storage",
		title: "10. Cookies and similar storage",
		summary: "The Cookie Policy lists the current first- and third-party services, cookies, local storage, session storage, purposes, and consent status.",
		details: ["Strictly necessary storage supports account security, privacy choices, and protected forms. Optional functionality and measurement services remain off until you choose them. Privacy preferences can be changed later in Settings → Account, the public footer or Cookie Policy. Basic cookieless audience statistics remain active independently of these choices."],
	},
	{
		id: "recipients-and-processors",
		title: "11. Who receives information",
		summary: "We disclose personal data only where needed to provide Clipify, comply with law, protect rights, or complete a transaction you request.",
		items: [
			"Twitch Interactive, Inc. for authentication, channel data, clips, chat, rewards, and connected Twitch functionality.",
			"Discord Inc. for connecting your server, posting clips, and answering commands in the servers and channels you select.",
			"Google Ireland Limited and Google LLC (YouTube) for connecting your channel, uploading the videos you choose to post, and streaming to your channel with the Runner.",
			"TikTok Technology Limited and affiliated TikTok companies for connecting your account and publishing the videos you approve.",
			"Meta Platforms Ireland Limited and affiliated Meta companies (Instagram) for connecting your account and publishing your videos.",
			"Armitage Labs OÜ (Creem), Estonia, as merchant of record for checkout, subscriptions, payments, fraud prevention, invoices, and tax handling.",
			"Stripe group companies for subscriptions started before the move to Creem, and for refunds, disputes, and records of earlier payments.",
			"Cloudflare, Inc. for Turnstile abuse prevention and network security on protected flows.",
			"Functional Software, Inc. (Sentry) for error monitoring and, after consent, browser measurement and Session Replay. The Clipify Sentry project uses the EU data region.",
			"Clipify-operated infrastructure for hosting, PostgreSQL storage, Umami statistics, Chatwoot support, Formbricks surveys, and UseSend communications.",
			"Authorities, courts, advisers, or a successor operator where disclosure is legally required or necessary to protect rights and complete a lawful business transfer.",
		],
		details: ["For transparency, the provider notices below explain how these providers handle personal data in their own roles. Clipify remains responsible for the processing described in this policy, and these provider notices do not replace Clipify's disclosures."],
		linkHeading: "Provider privacy notices",
		links: [
			{ label: "Twitch Privacy Notice", href: "https://www.twitch.tv/p/en/legal/privacy-notice/" },
			{ label: "Discord Privacy Policy", href: "https://discord.com/privacy" },
			{ label: "Google Privacy Policy", href: "http://www.google.com/policies/privacy" },
			{ label: "Google security settings", href: "https://security.google.com/settings/security/permissions" },
			{ label: "TikTok Privacy Policy", href: "https://www.tiktok.com/legal/page/eea/privacy-policy/en" },
			{ label: "Meta Privacy Policy", href: "https://www.facebook.com/privacy/policy/" },
			{ label: "Creem Privacy Policy", href: "https://www.creem.io/privacy" },
			{ label: "Stripe Privacy Policy", href: "https://stripe.com/privacy" },
			{ label: "Cloudflare Privacy Policy", href: "https://www.cloudflare.com/privacypolicy/" },
			{ label: "Sentry Privacy Policy", href: "https://sentry.io/privacy/" },
		],
	},
	{
		id: "international-transfers",
		title: "12. International transfers",
		summary: "Some providers are based in or can process data from countries outside the EU or EEA, particularly the United States.",
		details: ["Where the GDPR requires a transfer safeguard, we rely on an applicable adequacy decision, the EU Standard Contractual Clauses, or another legally permitted mechanism together with supplementary measures where appropriate. Self-hosted Clipify services are operated in the European Union unless a service disclosure states otherwise."],
	},
	{
		id: "retention",
		title: "13. How long we keep information",
		summary: "We keep personal data only while it is needed for the purpose described, an active account or contract, security, or a legal retention duty.",
		items: [
			"Authentication nonces normally expire after ten minutes and active account-session cookies after two hours.",
			"Consent choices are retained for six months before renewal is requested.",
			"The link to your Discord account is kept until you disconnect it in the settings or your account is deleted.",
			"Discord connections, the chosen channel, and the list of posts are kept until you remove the destination, disconnect the server, or your account is deleted. Automation settings and records of processed streams are kept until your account is deleted.",
			"YouTube, TikTok, and Instagram tokens are deleted when you disconnect the account or your Clipify account is deleted. The list of posts is kept until you remove the destination, disconnect the account, or your Clipify account is deleted.",
			"Support conversations are kept until resolved or deletion is requested, unless a legal or dispute-related need requires longer retention.",
			"Billing, invoice, and transaction records are retained for applicable tax and commercial-law periods.",
			"Operational logs, diagnostics, caches, and backups are rotated according to their purpose, risk, and configured retention. Sentry data follows the configured project retention period.",
		],
		details: ["When information is no longer needed, it is deleted or anonymized. Residual copies can remain in backups until the relevant backup is overwritten, subject to restricted access and restoration controls."],
	},
	{
		id: "individual-rights",
		title: "14. Your privacy rights",
		summary: "Where the applicable requirements are met, you can request access, correction, deletion, restriction, portability, or object to processing based on legitimate interests.",
		details: ["You can withdraw consent at any time for future processing without affecting processing that was lawful before withdrawal. You also have the right to complain to a data-protection supervisory authority. The Privacy Requests page explains how to contact us and how identity verification works."],
	},
	{
		id: "automated-decisions",
		title: "15. Automated decisions",
		summary: "Clipify does not use personal data to make solely automated decisions that produce legal or similarly significant effects for you.",
		details: ["Automated security, rate-limit, eligibility, and entitlement checks can affect an individual request or feature, but they do not replace any right to contact us about an incorrect outcome."],
	},
	{
		id: "children",
		title: "16. Children",
		summary: "Clipify is not directed to children below the minimum age required by Twitch or applicable law.",
		details: ["If you are not legally able to agree to the Terms yourself, a parent or legal guardian must provide any authorization required by applicable law. Contact us if you believe a child supplied personal data without the required authorization."],
	},
	{
		id: "complaint-routes",
		title: "17. Questions and complaints",
		summary: "Please contact contact@clipify.us first so we can investigate and respond.",
		details: ["You may also complain to the supervisory authority responsible for your habitual residence, workplace, or the alleged infringement. For the operator's German establishment, the competent authority is the State Commissioner for Data Protection and Freedom of Information Baden-Württemberg (LfDI Baden-Württemberg)."],
	},
	{
		id: "material-changes",
		title: "18. Changes to this policy",
		summary: "We update this policy when Clipify, its providers, or applicable requirements materially change.",
		details: ["The version and effective date appear at the top of the document. Where a change requires notice or renewed consent, we will provide it before the affected processing begins. We recommend reviewing this page periodically."],
	},
];
