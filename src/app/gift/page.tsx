import { redirect } from "next/navigation";
import { validateAuth } from "@actions/auth";

/** A short link for emails and posts: it opens the gift window in the dashboard. */
export default async function GiveAGift() {
	redirect((await validateAuth()) ? "/dashboard?gift=1" : "/login?returnUrl=%2Fgift");
}
