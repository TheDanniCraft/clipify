import { shownEmail } from "@/auth/placeholder-email";
import { redirect } from "next/navigation";
import { getAuthSession } from "@/auth/session";
import { safeReturnPath } from "@/auth/return-url";
import { resolveTeamSignIn } from "@/auth/team-sign-in";
import EditorSignIn from "./EditorSignIn";

export default async function EditorLogin({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
	const parameters = await searchParams;
	const oauthAuthorization = (typeof parameters.client_id === "string" && typeof parameters.sig === "string") || typeof parameters.oauthRetry === "string";
	const returnUrl = safeReturnPath(parameters.returnUrl) ?? "/dashboard";
	const session = oauthAuthorization ? null : await getAuthSession();
	const landing = session && parameters.signedIn === "twitch" ? await resolveTeamSignIn(session, returnUrl) : null;
	if (landing && "redirectTo" in landing) redirect(landing.redirectTo);
	return <EditorSignIn returnUrl={returnUrl} signedInEmail={shownEmail(session?.user.email) ?? session?.user.name ?? null} initialWorkspaces={landing?.workspaces ?? null} twitchError={typeof parameters.error === "string" ? parameters.error : undefined} oauthAuthorization={oauthAuthorization} />;
}
