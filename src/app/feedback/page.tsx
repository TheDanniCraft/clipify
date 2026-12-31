import { redirect } from "next/navigation";
import { validateAuth } from "@actions/auth";
import { ownsCreator } from "@/auth/creator-ownership";
import { surveyLink } from "@/server/feedback-survey";

/** A short link for emails: it opens the survey for the account that is signed in. */
export default async function Feedback() {
	const user = await validateAuth();
	if (!user) redirect("/login?returnUrl=%2Ffeedback");
	// The thank-you belongs to the creator, not to their team or an admin who views the account.
	const isCreator = !("adminView" in user && user.adminView) && (await ownsCreator(user.id));
	redirect((isCreator && surveyLink(user.id)) || "/dashboard");
}
