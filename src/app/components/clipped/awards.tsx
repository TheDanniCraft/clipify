"use client";
import { type CSSProperties } from "react";
import { Button, Chip, Dropdown, Label } from "@heroui/react";
import { IconArrowBackUp, IconBolt, IconCalendarCheck, IconCheck, IconClockHour11, IconFlame, IconFocus2, IconHearts, IconHourglass, IconLayoutGrid, IconLock, IconRefresh, IconSeedling, IconStar, IconSunrise, IconTargetArrow } from "@tabler/icons-react";
import Logo from "@components/logo";
import FoilCard from "@components/membership/FoilCard";
import { MIN_NOMINEES, type CardOf, type ClippedRecap, type CommunityRole, type RoleKey } from "@lib/clipped/types";
import { roleClaims, roleFact, roleScore, roleTitles, useRecapFormat, voteFor } from "./format";
import { Frame, Person, Strong, step } from "./parts";
import { awardsTiming } from "./timing";
import type { Answers } from "./useAnswers";
import styles from "./clipped.module.css";

const icons: Record<RoleKey, typeof IconStar> = {
	"never-alone": IconHearts,
	"main-character": IconStar,
	"trigger-happy": IconFlame,
	sharpshooter: IconFocus2,
	rookie: IconSeedling,
	storyteller: IconHourglass,
	"short-and-sweet": IconBolt,
	"night-owl": IconClockHour11,
	"early-bird": IconSunrise,
	"all-rounder": IconLayoutGrid,
	"welcome-back": IconArrowBackUp,
	"first-on-the-scene": IconTargetArrow,
	"always-there": IconCalendarCheck,
};

export type Quiz = {
	/** Null until they are locked in. */
	answers: Answers | null;
	votes: Answers;
	setVotes: (votes: Answers) => void;
	/** Asks for a confirmation, then locks in the votes. */
	finish: () => void;
	/** The award this page is about. Without one it is the vote, or all winners together. */
	award?: CommunityRole;
	isResult: boolean;
	/** Goes to the page of an award, or to all winners. */
	open: (key?: RoleKey) => void;
	/** Only the sample can start over. */
	voteAgain?: () => void;
};

const grid = "grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4";
const tile = "relative flex h-full min-h-48 w-full md:min-h-46 min-w-0 flex-col items-center justify-center gap-1 whitespace-normal rounded-2xl border-2 px-3 py-4 text-center transition-colors";

function Faces({ names, recap, className, overlap = "-space-x-3" }: { names: string[]; recap: ClippedRecap; className: string; overlap?: string }) {
	return (
		<span className={`flex shrink-0 ${overlap}`}>
			{names.map((name) => (
				<Person key={name} name={name} avatars={recap.avatars} large className={className} />
			))}
		</span>
	);
}

/** One award on the board: what it is for and, once there is one, who it goes to. */
function TileContent({ role, names, recap }: { role: CommunityRole; names?: string[]; recap: ClippedRecap }) {
	const format = useRecapFormat();
	const Icon = icons[role.key];
	return names ? (
		<>
			<span key={voteFor(names)} className={`mb-2 ${styles.pop}`}>
				<Faces names={names} recap={recap} className='size-16' />
			</span>
			<span className='w-full shrink-0 break-words text-base font-bold leading-tight text-foreground md:text-lg'>{format.list(names)}</span>
			<span className='flex items-center gap-1.5 text-sm font-medium text-accent-soft-foreground'>
				<Icon className='size-4 shrink-0' aria-hidden='true' />
				{roleTitles[role.key]}
			</span>
		</>
	) : (
		<>
			<span className='mb-2 flex size-16 items-center justify-center rounded-full bg-accent-soft text-accent-soft-foreground'>
				<Icon className='size-8' aria-hidden='true' />
			</span>
			<span className='text-lg font-bold leading-tight text-foreground'>{roleTitles[role.key]}</span>
			<span className='text-balance text-sm leading-snug text-muted'>{roleClaims[role.key]}</span>
		</>
	);
}

/** All awards at once. Each opens a short list of viewers to choose from. */
function Vote({ roles, recap, votes, setVotes, finish }: { roles: CommunityRole[]; recap: ClippedRecap } & Pick<Quiz, "votes" | "setVotes" | "finish">) {
	const format = useRecapFormat();
	const count = roles.filter(({ key }) => votes[key]).length;
	return (
		<Frame title='Who wins your awards?' lead='They all go to viewers who clipped you this year. Open an award and vote. You can only lock in once.'>
			<div className='space-y-6'>
				<ul className={grid}>
					{roles.map((role, index) => {
						const voted = role.options.find((names) => voteFor(names) === votes[role.key]);
						return (
							<li key={role.key} className={`min-w-0 ${styles.rise}`} style={step(index)}>
								<Dropdown>
									<Dropdown.Trigger aria-label={`${roleTitles[role.key]}: ${roleClaims[role.key]}. ${voted ? `Your vote: ${format.list(voted)}` : "No vote yet"}`} className={`${tile} cursor-pointer ${voted ? "border-accent bg-accent-soft" : "border-transparent bg-surface hover:bg-surface-secondary"}`}>
										<TileContent role={role} names={voted} recap={recap} />
									</Dropdown.Trigger>
									<Dropdown.Popover className='min-w-64 border border-separator' placement='bottom'>
										<Dropdown.Menu aria-label={roleClaims[role.key]} selectionMode='single' disallowEmptySelection selectedKeys={voted ? [voteFor(voted)] : []} onSelectionChange={(keys) => setVotes({ ...votes, [role.key]: String([...keys][0]) })}>
											{role.options.map((names) => (
												<Dropdown.Item key={voteFor(names)} id={voteFor(names)} textValue={format.list(names)} className='min-h-12 gap-3'>
													<Faces names={names} recap={recap} className='size-8' overlap='-space-x-2' />
													<Label className='min-w-0 flex-1 break-words text-base'>{format.list(names)}</Label>
													<Dropdown.ItemIndicator />
												</Dropdown.Item>
											))}
										</Dropdown.Menu>
									</Dropdown.Popover>
								</Dropdown>
							</li>
						);
					})}
				</ul>
				<div className='flex flex-wrap items-center justify-end gap-4'>
					<p className='mr-auto text-lg text-muted tabular-nums' aria-live='polite'>
						{count} of {roles.length} voted
					</p>
					{count ? (
						<Button size='lg' className='h-14 gap-3 px-12 text-lg font-bold max-md:w-full' onPress={finish}>
							<IconLock className='size-6' />
							Lock in
						</Button>
					) : (
						<Button size='lg' variant='tertiary' className='h-14 px-10 text-lg max-md:w-full' onPress={finish}>
							Skip voting
						</Button>
					)}
				</div>
			</div>
		</Frame>
	);
}

/** The vote after it was locked in: what was picked, but nothing to change anymore. */
function LockedVotes({ roles, recap, votes, open, voteAgain }: { roles: CommunityRole[]; recap: ClippedRecap; votes: Answers } & Pick<Quiz, "open" | "voteAgain">) {
	const count = roles.filter(({ key }) => votes[key]).length;
	return (
		<Frame title={count ? "Your votes are locked in" : "You skipped the vote"} lead={count ? `You voted on ${count} of ${roles.length} awards.` : "The winners are waiting on the next pages."}>
			<div className='space-y-6'>
				<ul className={grid}>
					{roles.map((role) => {
						const names = votes[role.key]?.split("+");
						return (
							<li key={role.key} className={`${tile} border-transparent bg-surface ${names ? "" : "opacity-50"}`}>
								<TileContent role={role} names={names} recap={recap} />
							</li>
						);
					})}
				</ul>
				<div className='flex flex-wrap items-center justify-end gap-4'>
					{voteAgain ? <ResetVotes onPress={voteAgain} /> : null}
					<Button size='lg' className='h-14 px-10 text-lg font-bold max-md:w-full' onPress={() => open(roles[0].key)}>
						See the winners
					</Button>
				</div>
			</div>
		</Frame>
	);
}

const ResetVotes = ({ onPress }: { onPress: () => void }) => (
	<Button variant='tertiary' onPress={onPress}>
		<IconRefresh className='size-4' />
		Reset votes
	</Button>
);

/** One award: the card turns over, then the ranking comes in next to it. */
function Spotlight({ role, recap, vote }: { role: CommunityRole; recap: ClippedRecap; vote?: string }) {
	const format = useRecapFormat();
	const Icon = icons[role.key];
	const after = (index: number) => ({ animationDelay: `${awardsTiming.ranking + index * awardsTiming.perPlace}ms` });
	return (
		<div className='grid items-center gap-8 md:min-h-[33rem] md:grid-cols-[19rem_minmax(0,1fr)] md:gap-12 lg:gap-20'>
			<div className={`mx-auto w-full max-w-76 ${styles.award}`} style={{ "--at": `${awardsTiming.flip}ms` } as CSSProperties}>
				<div className={styles.awardFront}>
					<FoilCard label={`${roleTitles[role.key]}: ${format.list(role.names)}`}>
						<div className='flex items-center justify-between gap-3'>
							<span className='flex items-center gap-2 text-lg font-bold tracking-tight'>
								<Logo size={28} aria-hidden='true' />
								Clipped
							</span>
							<span className='text-sm font-medium tabular-nums text-[#cfb9eb]'>{recap.year}</span>
						</div>
						<div className='my-auto flex min-w-0 flex-col items-center gap-4 text-center'>
							<span className='flex -space-x-6'>
								{role.names.map((name) => (
									<span key={name} className='rounded-full bg-[linear-gradient(135deg,#b99aebbb,#413f92,#8d42f9aa)] p-1 shadow-[0_0_36px_#8d42f955]'>
										<Person name={name} avatars={recap.avatars} large className={`border-3 border-[#171020] ${role.names.length > 1 ? "size-24" : "size-32"}`} />
									</span>
								))}
							</span>
							<p className='w-full text-balance break-words text-2xl font-bold leading-tight tracking-tight'>{format.list(role.names)}</p>
							<p className='flex items-center gap-2 rounded-full border border-[#b99aeb55] bg-[#8d42f926] px-3 py-1.5 text-sm font-semibold text-[#decafa]'>
								<Icon className='size-4 shrink-0' aria-hidden='true' />
								{roleTitles[role.key]}
							</p>
						</div>
						<p className='flex min-h-16 items-center justify-center text-balance border-t border-[#b99aeb40] pt-4 text-center text-sm leading-snug text-[#decafa]'>{roleFact(role, format)}</p>
					</FoilCard>
				</div>
				<div aria-hidden='true' className={styles.awardBack}>
					<FoilCard>
						<span className='m-auto flex size-40 items-center justify-center rounded-full bg-[radial-gradient(circle,#8d42f966,transparent_70%)]'>
							<Logo size={112} />
						</span>
					</FoilCard>
				</div>
			</div>
			<div className='min-w-0 space-y-6'>
				<div className='space-y-3'>
					<h2 className={`text-balance text-4xl font-bold leading-[1.05] tracking-tight md:text-6xl ${styles.rise}`}>{roleTitles[role.key]}</h2>
					<p className={`text-pretty text-lg text-muted md:text-xl ${styles.rise}`} style={step(1)}>
						{roleClaims[role.key]}
					</p>
				</div>
				{role.ranking.length > 1 ? (
					<ol className='divide-y divide-separator'>
						{role.ranking.map((entry, index) => {
							const isVote = vote === voteFor(entry.names);
							return (
								<li key={voteFor(entry.names)} className={`-mx-3 flex min-h-14 items-center gap-3 px-3 py-2 text-base md:gap-4 md:text-lg ${index ? "" : "font-bold"} ${isVote ? `rounded-xl border-transparent ${index ? "bg-accent-soft" : "bg-success-soft"}` : ""} ${styles.rise}`} style={after(index)}>
									<span className={`w-5 shrink-0 tabular-nums ${index ? "text-muted" : "text-accent-soft-foreground"}`}>{index + 1}</span>
									<Faces names={entry.names} recap={recap} className='size-10' />
									<span className='flex min-w-0 flex-1 flex-wrap items-center gap-x-3 leading-tight'>
										<span className='min-w-0 break-words'>{format.list(entry.names)}</span>
										{isVote ? (
											<Chip size='sm' variant='primary' color={index ? "accent" : "success"}>
												{index ? null : <IconCheck className='size-3.5' aria-hidden='true' />}
												{index ? "Your vote" : "You knew it"}
											</Chip>
										) : null}
									</span>
									<span className='shrink-0 tabular-nums'>{roleScore(role.key, entry, format)}</span>
								</li>
							);
						})}
					</ol>
				) : null}
			</div>
		</div>
	);
}

function Results({ roles, recap, votes, open, voteAgain }: { roles: CommunityRole[]; recap: ClippedRecap; votes: Answers } & Pick<Quiz, "open" | "voteAgain">) {
	const format = useRecapFormat();
	const voted = roles.filter(({ key }) => votes[key]);
	const right = voted.filter(({ key, names }) => votes[key] === voteFor(names)).length;
	return (
		<Frame
			title={
				voted.length ? (
					<>
						You got{" "}
						<Strong>
							{right} of {voted.length}
						</Strong>{" "}
						right
					</>
				) : (
					"The viewers who made your year"
				)
			}
			lead='Open an award to see who came close.'
		>
			<div className='space-y-6'>
				<ul className={grid}>
					{roles.map((item, index) => (
						<li key={item.key} className={`min-w-0 ${styles.rise}`} style={step(index)}>
							<Button aria-label={`${roleTitles[item.key]}: ${format.list(item.names)}`} className={`${tile} border-transparent bg-surface font-normal hover:bg-surface-secondary`} onPress={() => open(item.key)}>
								<TileContent role={item} names={item.names} recap={recap} />
								{votes[item.key] === voteFor(item.names) ? (
									<span className='absolute right-3 top-3 flex size-7 items-center justify-center rounded-full bg-success text-success-foreground'>
										<IconCheck className='size-4' aria-hidden='true' />
										<span className='sr-only'>You knew it</span>
									</span>
								) : null}
							</Button>
						</li>
					))}
				</ul>
				{voteAgain ? (
					<div className='flex justify-end'>
						<ResetVotes onPress={voteAgain} />
					</div>
				) : null}
			</div>
		</Frame>
	);
}

/** First the vote, then a page for each award, then all winners and how many votes were right. */
export default function Awards({ card: { roles }, recap, quiz }: { card: CardOf<"roles">; recap: ClippedRecap; quiz: Quiz }) {
	const { answers, award, isResult, open, voteAgain } = quiz;
	if (award)
		return (
			<div className={`m-auto flex w-full flex-col gap-8 ${styles.page}`}>
				<Spotlight role={award} recap={recap} vote={answers?.[award.key]} />
			</div>
		);
	if (isResult) return <Results roles={roles} recap={recap} votes={answers ?? {}} open={open} voteAgain={answers ? voteAgain : undefined} />;
	if (answers) return <LockedVotes roles={roles} recap={recap} votes={answers} open={open} voteAgain={voteAgain} />;
	return <Vote roles={roles} recap={recap} votes={quiz.votes} setVotes={quiz.setVotes} finish={quiz.finish} />;
}

/** Small channels don't have enough people to vote between. */
export const isGuessable = (card: Pick<CardOf<"roles">, "roles">) => card.roles.every((role) => role.options.length >= MIN_NOMINEES);
