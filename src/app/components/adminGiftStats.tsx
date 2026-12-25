import { Card, Link } from "@heroui/react";
import type { InstanceHealthSnapshot } from "@lib/instanceHealth";

export default function AdminGiftStats({ stats }: { stats: InstanceHealthSnapshot["gifts"] }) {
	const { links, opened, byKind } = stats;
	const cards = [
		["Gift links", links.total],
		["Can be opened", links.active],
		["Not opened yet", links.unopened],
		["Times opened", opened.total],
		["Opened in 24 hours", opened.last24h],
		["Saved for later", opened.saved],
		["Opened with a card", opened.withCard],
	] as const;
	return (
		<Card role='region' aria-label='Gifts'>
			<Card.Header className='flex flex-row items-start justify-between gap-4'>
				<div>
					<h2 className='text-lg font-semibold'>Gifts</h2>
					<Card.Description>Pro given away through links. Saved gifts start when the person&apos;s current Pro ends.</Card.Description>
				</div>
				<Link href='/admin/gifts' className='shrink-0 text-sm'>
					Gift links
				</Link>
			</Card.Header>
			<Card.Content className='flex flex-col gap-4'>
				<div className='grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7'>
					{cards.map(([label, value]) => (
						<div key={label} className='rounded-lg border border-border p-3'>
							<p className='text-xs text-muted'>{label}</p>
							<p className='text-xl font-semibold tabular-nums'>{value.toLocaleString()}</p>
						</div>
					))}
				</div>
				<p className='text-sm text-muted'>
					Opened by kind: {byKind.free.opened.toLocaleString()} from {byKind.free.links.toLocaleString()} free gifts, {byKind.bought.opened.toLocaleString()} from {byKind.bought.links.toLocaleString()} bought gifts, {byKind.admin.opened.toLocaleString()} through {byKind.admin.links.toLocaleString()} admin links.
				</p>
			</Card.Content>
		</Card>
	);
}
