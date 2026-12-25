export const SERVICE_STATUS_PAGE_URL = "https://status.clipify.us";

const STATUS_PAGE_ID = "5e83ad68-3e1e-4575-80dd-ff3f7307b375";

// OneUptime's public summary: the overall status, each resource and any maintenance in progress.
export const SERVICE_STATUS_SUMMARY_URL = `${SERVICE_STATUS_PAGE_URL}/status-page-api/summary/${STATUS_PAGE_ID}`;

type SummaryStatus = { isOperational?: boolean } | null | undefined;

export type ServiceStatusSummary = {
	overallStatus?: SummaryStatus;
	resources?: { currentStatus?: SummaryStatus; isMonitored?: boolean }[];
	ongoingScheduledMaintenance?: unknown[];
};

export type ServiceStatusBadge = { color: string; text: string };

export const UNKNOWN_SERVICE_STATUS: ServiceStatusBadge = { color: "#ffffff", text: "Service status unknown" };

export function serviceStatusBadge(summary: ServiceStatusSummary | null | undefined): ServiceStatusBadge {
	if (!summary?.overallStatus) return UNKNOWN_SERVICE_STATUS;
	if (summary.ongoingScheduledMaintenance?.length) return { color: "#006FEE", text: "Under maintenance" };
	if (summary.overallStatus.isOperational) return { color: "var(--success)", text: "All systems operational" };

	const monitored = (summary.resources ?? []).filter((resource) => resource.isMonitored !== false && resource.currentStatus);
	const allDown = monitored.length > 0 && monitored.every((resource) => !resource.currentStatus?.isOperational);
	return allDown ? { color: "var(--danger)", text: "Major outage" } : { color: "var(--warning)", text: "Partial outage" };
}
