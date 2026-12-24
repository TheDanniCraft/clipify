"use client";

import { useState, type FormEvent } from "react";
import { Button, Card, Checkbox, Chip, Description, FieldError, Form, Input, Label, NumberField, Table, TextArea, TextField } from "@heroui/react";
import { IconCheck, IconCopy, IconGift } from "@tabler/icons-react";
import { closeAdminGiftAction, createAdminGiftAction, type AdminGift } from "@actions/giftsAdmin";
import { useCopy } from "@components/gift/copyGiftLink";
import LocalizedDate from "@components/localizedDate";
import GiftThemePicker from "@components/gift/giftThemePicker";
import { ALL_GIFT_THEMES, DEFAULT_GIFT_THEME, GIFT_MESSAGE_LENGTH, giftLength } from "@lib/gifts";
import type { GiftTheme } from "@lib/giftThemes";
import DateTimeField from "../migration/date-time-field";

const STATUS = { active: { label: "Active", color: "success" }, used: { label: "Used", color: "default" }, closed: { label: "Ended", color: "default" } } as const;

function NumberInput({ label, description, value, minValue = 1, maxValue, onChange }: { label: string; description: string; value: number; minValue?: number; maxValue: number; onChange: (value: number) => void }) {
	return (
		<NumberField fullWidth isRequired variant='secondary' minValue={minValue} maxValue={maxValue} value={value} onChange={onChange}>
			<Label>{label}</Label>
			<NumberField.Group>
				<NumberField.DecrementButton />
				<NumberField.Input />
				<NumberField.IncrementButton />
			</NumberField.Group>
			<Description>{description}</Description>
			<FieldError />
		</NumberField>
	);
}

function GiftActions({ gift, onClose, isClosing }: { gift: AdminGift; onClose: () => void; isClosing: boolean }) {
	const { copied, copy } = useCopy();
	if (gift.status !== "active") return null;
	return (
		<div className='flex justify-end gap-2'>
			<Button size='sm' variant='secondary' onPress={() => void copy(gift.url)}>
				{copied === "yes" ? <IconCheck aria-hidden='true' className='size-4' /> : <IconCopy aria-hidden='true' className='size-4' />}
				{copied === "yes" ? "Copied" : copied === "failed" ? "Copying failed" : "Copy link"}
			</Button>
			<Button size='sm' variant='danger-soft' isPending={isClosing} onPress={onClose}>
				End link
			</Button>
		</div>
	);
}

export default function GiftsAdmin({ initialGifts, adminName, monthlyPrice }: { initialGifts: AdminGift[]; adminName: string; monthlyPrice: string }) {
	const [gifts, setGifts] = useState(initialGifts);
	const [senderName, setSenderName] = useState(adminName);
	const [message, setMessage] = useState("");
	const [theme, setTheme] = useState<GiftTheme>(DEFAULT_GIFT_THEME);
	const [months, setMonths] = useState(1);
	const [maxUses, setMaxUses] = useState(1);
	const [expiresAt, setExpiresAt] = useState<string | null>(null);
	const [requiresCard, setRequiresCard] = useState(false);
	const [pending, setPending] = useState<string | null>(null);
	const [problem, setProblem] = useState<string | null>(null);

	async function create(event: FormEvent) {
		event.preventDefault();
		if (pending) return;
		setPending("create");
		setProblem(null);
		try {
			const result = await createAdminGiftAction({ senderName, message, theme, months, maxUses, expiresAt, requiresCard });
			if (result.ok) setGifts(result.gifts);
			else setProblem(result.field === "expiresAt" ? "expiresAt" : "Check the fields and try again.");
		} catch {
			setProblem("The link wasn't created. Try again in a moment.");
		}
		setPending(null);
	}
	async function close(id: string) {
		setPending(id);
		setProblem(null);
		try {
			setGifts(await closeAdminGiftAction(id));
		} catch {
			setProblem("The link wasn't ended. Try again in a moment.");
		}
		setPending(null);
	}

	return (
		<div className='mt-6 flex flex-col gap-6 pb-10'>
			<Card>
				<Card.Header>
					<Card.Title>New gift link</Card.Title>
					<Card.Description>Everyone can open a link once. People who already pay keep the time for when their plan ends.</Card.Description>
				</Card.Header>
				<Card.Content>
					<Form className='flex flex-col gap-5' onSubmit={(event) => void create(event)}>
						<div className='grid gap-5 md:grid-cols-2'>
							<TextField isRequired maxLength={40} value={senderName} onChange={setSenderName}>
								<Label>From</Label>
								<Input variant='secondary' />
								<Description>They see &quot;{senderName.trim() || adminName} sent you a present&quot;.</Description>
								<FieldError />
							</TextField>
							<NumberInput label='Months of Pro' description='From 1 to 12 months for each person.' value={months} maxValue={12} onChange={setMonths} />
							<NumberInput label='How many people can open it' description='Enter 0 for no limit. Each person can open it once.' value={maxUses} minValue={0} maxValue={10000} onChange={setMaxUses} />
							<DateTimeField label='Link works until' value={expiresAt} onChange={setExpiresAt} description='Leave empty for a link without an end.' errorMessage={problem === "expiresAt" ? "Choose a time in the future." : undefined} />
						</div>
						<TextField maxLength={GIFT_MESSAGE_LENGTH} value={message} onChange={setMessage}>
							<Label>Message (optional)</Label>
							<TextArea variant='secondary' rows={2} />
							<Description>Everyone sees it when they open the gift. {GIFT_MESSAGE_LENGTH - message.length} characters left.</Description>
						</TextField>
						<GiftThemePicker themes={ALL_GIFT_THEMES} value={theme} onChange={setTheme} />
						<Checkbox variant='secondary' isSelected={requiresCard} onChange={setRequiresCard}>
							<Checkbox.Content>
								<Checkbox.Control>
									<Checkbox.Indicator />
								</Checkbox.Control>
								Ask for a card
							</Checkbox.Content>
						</Checkbox>
						{requiresCard ? <p className='text-sm text-muted'>They go through the checkout. After the free time, Pro renews at {monthlyPrice} a month until they cancel. People who already have Pro don&apos;t need a card, and their months are saved for later.</p> : null}
						{problem && problem !== "expiresAt" ? (
							<p role='alert' className='text-sm text-danger'>
								{problem}
							</p>
						) : null}
						<Button type='submit' className='self-start' isPending={pending === "create"}>
							<IconGift aria-hidden='true' className='size-5' />
							Create link
						</Button>
					</Form>
				</Card.Content>
			</Card>
			<Card>
				<Card.Header>
					<Card.Title>Your links</Card.Title>
				</Card.Header>
				<Card.Content>
					<Table>
						<Table.ScrollContainer>
							<Table.Content aria-label='Your gift links' className='min-w-205'>
								<Table.Header>
									<Table.Column isRowHeader>Link</Table.Column>
									<Table.Column>From</Table.Column>
									<Table.Column>Pro</Table.Column>
									<Table.Column>Opened</Table.Column>
									<Table.Column>Works until</Table.Column>
									<Table.Column>Card</Table.Column>
									<Table.Column>Status</Table.Column>
									<Table.Column>
										<span className='sr-only'>Actions</span>
									</Table.Column>
								</Table.Header>
								<Table.Body renderEmptyState={() => <p className='py-10 text-center text-muted'>No gift links yet. The first one you create appears here.</p>}>
									{gifts.map((gift) => (
										<Table.Row key={gift.id} id={gift.id}>
											<Table.Cell className='whitespace-nowrap font-medium'>{gift.url.split("/").pop()}</Table.Cell>
											<Table.Cell>{gift.senderName}</Table.Cell>
											<Table.Cell className='whitespace-nowrap'>{giftLength(gift.months)}</Table.Cell>
											<Table.Cell className='whitespace-nowrap tabular-nums'>{gift.maxUses ? `${gift.uses.toLocaleString()} of ${gift.maxUses.toLocaleString()}` : `${gift.uses.toLocaleString()}, no limit`}</Table.Cell>
											<Table.Cell className='whitespace-nowrap'>{gift.expiresAt ? <LocalizedDate value={gift.expiresAt} /> : "No end"}</Table.Cell>
											<Table.Cell>{gift.requiresCard ? "Needed" : "No"}</Table.Cell>
											<Table.Cell>
												<Chip size='sm' variant='soft' color={STATUS[gift.status].color}>
													{STATUS[gift.status].label}
												</Chip>
											</Table.Cell>
											<Table.Cell>
												<GiftActions gift={gift} isClosing={pending === gift.id} onClose={() => void close(gift.id)} />
											</Table.Cell>
										</Table.Row>
									))}
								</Table.Body>
							</Table.Content>
						</Table.ScrollContainer>
					</Table>
				</Card.Content>
			</Card>
		</div>
	);
}
