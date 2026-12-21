import { serviceStatusBadge, UNKNOWN_SERVICE_STATUS } from "@lib/serviceStatus";

const up = { isOperational: true };
const down = { isOperational: false };

describe("serviceStatusBadge", () => {
	it("reports all systems operational", () => {
		expect(serviceStatusBadge({ overallStatus: up, resources: [{ currentStatus: up, isMonitored: true }] })).toEqual({ color: "var(--success)", text: "All systems operational" });
	});

	it("reports a partial outage when some monitored resources are down", () => {
		expect(
			serviceStatusBadge({
				overallStatus: down,
				resources: [
					{ currentStatus: down, isMonitored: true },
					{ currentStatus: up, isMonitored: true },
				],
			}).text,
		).toBe("Partial outage");
	});

	it("reports a major outage when every monitored resource is down", () => {
		const badge = serviceStatusBadge({
			overallStatus: down,
			resources: [
				{ currentStatus: down, isMonitored: true },
				{ currentStatus: null, isMonitored: false },
			],
		});
		expect(badge).toEqual({ color: "var(--danger)", text: "Major outage" });
	});

	it("reports maintenance while an event is in progress", () => {
		expect(serviceStatusBadge({ overallStatus: up, ongoingScheduledMaintenance: [{}] }).text).toBe("Under maintenance");
	});

	it("reports an unknown status when nothing is monitored or the response is empty", () => {
		expect(serviceStatusBadge({ overallStatus: null })).toBe(UNKNOWN_SERVICE_STATUS);
		expect(serviceStatusBadge(undefined)).toBe(UNKNOWN_SERVICE_STATUS);
	});
});
