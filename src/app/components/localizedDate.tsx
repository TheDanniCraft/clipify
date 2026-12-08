"use client";
import { useSyncExternalStore, type ComponentProps } from "react";
import { useLocale } from "react-aria-components/I18nProvider";
import { formatDisplayDate } from "@lib/dateFormat";

const subscribeToHydration = () => () => undefined;
const browserReady = () => true;
const serverRender = () => false;

export default function LocalizedDate({ value, showTime = false, timeZone, ...props }: { value: Date | string; showTime?: boolean; timeZone?: string } & Omit<ComponentProps<"time">, "children" | "dateTime">) {
	const { locale } = useLocale();
	// The server cannot know the visitor's timezone. Server and hydration renders agree on UTC, then the browser's own zone takes over.
	const browserZoneKnown = useSyncExternalStore(subscribeToHydration, browserReady, serverRender);
	if (Number.isNaN(new Date(value).getTime())) return <span>Date unavailable</span>;
	const zone = timeZone ?? (browserZoneKnown ? undefined : "UTC");
	return (
		<time {...props} dateTime={typeof value === "string" ? value : value.toISOString()}>
			{formatDisplayDate(value, locale, { ...(showTime ? { hour: "2-digit", minute: "2-digit" } : {}), ...(zone ? { timeZone: zone } : {}), ...(timeZone && showTime ? { timeZoneName: "short" as const } : {}) })}
		</time>
	);
}
