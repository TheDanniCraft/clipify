"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect, useRef, useState } from "react";
import { isExternalDomMutationError } from "./externalDomMutation";

export function useSentryEventId(error: Error) {
	const capturedError = useRef<Error | null>(null);
	const [eventId, setEventId] = useState<string>();

	useEffect(() => {
		if (capturedError.current === error) return;
		capturedError.current = error;
		// Keep browser-tool crashes visible for trend watching without paging as an application error.
		setEventId(isExternalDomMutationError(error) ? Sentry.captureException(error, { level: "warning", tags: { cause: "external-dom-mutation" } }) : Sentry.captureException(error));
	}, [error]);

	return eventId;
}

export function formatErrorReference(eventId: string | undefined) {
	return eventId ? " Reference: " + eventId : "";
}
