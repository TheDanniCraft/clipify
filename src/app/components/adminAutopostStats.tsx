"use client";
import { Card, Table } from "@heroui/react";
import type { InstanceHealthSnapshot } from "@lib/instanceHealth";

const providerNames = { discord: "Discord", youtube: "YouTube", tiktok: "TikTok", instagram: "Instagram" } as const;

function duration(seconds: number) {
	if (seconds < 60) return `${Math.round(seconds)} s`;
	if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
	return `${(seconds / 3600).toFixed(1)} h`;
}

export default function AdminAutopostStats({ stats }: { stats: InstanceHealthSnapshot["autopost"] }) {
	const cards = [
		["Automations on", `${stats.automations.enabled.toLocaleString()} of ${stats.automations.total.toLocaleString()}`],
		["Posts waiting", stats.queue.waiting.toLocaleString()],
		["Longest wait", duration(stats.queue.oldestWaitSeconds)],
		["Being posted", (stats.queue.working + stats.queue.processing).toLocaleString()],
		["Waiting for approval", stats.queue.awaitingApproval.toLocaleString()],
		["Posted in 24 hours", stats.posts.posted24h.toLocaleString()],
		["Failed in 24 hours", stats.posts.failed24h.toLocaleString()],
		["Average delay", duration(stats.posts.averageDelaySeconds)],
		["Videos rendered", stats.renders.succeeded.toLocaleString()],
		["Average render", duration(stats.renders.averageSeconds)],
	] as const;
	const reasons = Object.entries(stats.failureReasons24h).sort(([, a], [, b]) => b - a);
	return (
		<Card role='region' aria-label='Automations'>
			<Card.Header>
				<h2 className='text-lg font-semibold'>Automations</h2>
				<Card.Description>Queue and results of automatic clip posts. Render numbers count from the last server start.</Card.Description>
			</Card.Header>
			<Card.Content className='flex flex-col gap-4'>
				<div className='grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5'>
					{cards.map(([label, value]) => (
						<div key={label} className='rounded-lg border border-border p-3'>
							<p className='text-xs text-muted'>{label}</p>
							<p className='text-xl font-semibold tabular-nums'>{value}</p>
						</div>
					))}
				</div>
				<p className='text-sm text-muted'>
					{stats.streams.waiting.toLocaleString()} ended streams waiting, {stats.queue.scheduled.toLocaleString()} posts planned for later, {stats.queue.paused.toLocaleString()} paused. {stats.renders.active.toLocaleString()} rendering now, {stats.renders.failed.toLocaleString()} renders failed, longest render {duration(stats.renders.longestSeconds)}. {stats.youtube.postedToday.toLocaleString()} YouTube uploads today.
				</p>
				{stats.workers.connected > 0 && (
					<p className='text-sm text-muted'>
						Render workers connected: {stats.workers.connected.toLocaleString()}, rendering {stats.workers.active.toLocaleString()} of up to {stats.workers.capacity.toLocaleString()} clips. {stats.workers.failed.toLocaleString()} clips went back to this server.
					</p>
				)}
				{stats.queue.stalled > 0 && (
					<p role='status' className='text-sm text-warning'>
						Interrupted posts waiting for recovery: {stats.queue.stalled.toLocaleString()}
					</p>
				)}
				{stats.youtube.quotaPaused > 0 && (
					<p role='status' className='text-sm text-warning'>
						YouTube daily limit reached. Uploads waiting for the reset: {stats.youtube.quotaPaused.toLocaleString()}
					</p>
				)}
				{reasons.length > 0 && <p className='text-sm text-muted'>Failures in 24 hours: {reasons.map(([reason, count]) => `${reason} (${count.toLocaleString()})`).join(", ")}</p>}
				<Table>
					<Table.ScrollContainer>
						<Table.Content aria-label='Automations by platform' className='min-w-[760px]'>
							<Table.Header>
								<Table.Column isRowHeader>Platform</Table.Column>
								<Table.Column>Places</Table.Column>
								<Table.Column>Automatic</Table.Column>
								<Table.Column>Waiting</Table.Column>
								<Table.Column>For approval</Table.Column>
								<Table.Column>Posted in 24 hours</Table.Column>
								<Table.Column>Failed in 24 hours</Table.Column>
								<Table.Column>Posted in total</Table.Column>
							</Table.Header>
							<Table.Body>
								{(Object.keys(providerNames) as (keyof typeof providerNames)[]).map((id) => {
									const row = stats.byProvider[id];
									return (
										<Table.Row key={id} id={id}>
											<Table.Cell>{providerNames[id]}</Table.Cell>
											<Table.Cell>{row.places.toLocaleString()}</Table.Cell>
											<Table.Cell>{row.automaticPlaces.toLocaleString()}</Table.Cell>
											<Table.Cell>{row.waiting.toLocaleString()}</Table.Cell>
											<Table.Cell>{row.awaitingApproval.toLocaleString()}</Table.Cell>
											<Table.Cell>{row.posted24h.toLocaleString()}</Table.Cell>
											<Table.Cell>{row.failed24h.toLocaleString()}</Table.Cell>
											<Table.Cell>{row.postedTotal.toLocaleString()}</Table.Cell>
										</Table.Row>
									);
								})}
							</Table.Body>
						</Table.Content>
					</Table.ScrollContainer>
				</Table>
			</Card.Content>
		</Card>
	);
}
