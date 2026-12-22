import { NextResponse } from "next/server";
import { captureUnexpectedError } from "@lib/sentryServer";
import { handleDiscordInteraction, verifyDiscordSignature } from "@/server/autopost/discord-interactions";

const MAX_BODY = 64 * 1024;

/** Discord's interactions endpoint for the slash commands of server and user installs. */
export async function POST(request: Request) {
	const publicKey = process.env.DISCORD_PUBLIC_KEY?.trim();
	if (!publicKey) return NextResponse.json({ error: "unavailable" }, { status: 503 });
	const body = await request.text();
	if (body.length > MAX_BODY || !verifyDiscordSignature(publicKey, request.headers.get("x-signature-ed25519"), request.headers.get("x-signature-timestamp"), body)) return NextResponse.json({ error: "invalid request signature" }, { status: 401 });
	try {
		const response = await handleDiscordInteraction(JSON.parse(body));
		return response ? NextResponse.json(response) : NextResponse.json({ error: "unsupported" }, { status: 400 });
	} catch (error) {
		captureUnexpectedError(error, "discord-interactions", "handle");
		return NextResponse.json({ type: 4, data: { content: "Something went wrong. Try again in a moment.", flags: 64 } });
	}
}
