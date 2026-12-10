import "server-only";
import { authorizeCreatorOperation } from "./authorize-operation";

/** True for the creator's own login, not for their team, an agency or an admin who views the account. */
export async function ownsCreator(creatorId: string) {
	const decision = await authorizeCreatorOperation({ creatorId, resourceOwnerId: creatorId, permission: "creator:read" });
	return decision.allowed && decision.accessPath === "owner";
}
