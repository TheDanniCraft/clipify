"use client";

import { Label, Radio, RadioGroup } from "@heroui/react";
import { themeById } from "@lib/giftThemes";
import GiftScene, { skyStyle } from "./giftScene";

/** Lets the sender choose how the present looks. With only one theme there is nothing to choose. */
export default function GiftThemePicker({ themes, value, onChange }: { themes: string[]; value: string; onChange: (theme: string) => void }) {
	if (themes.length < 2) return null;
	return (
		<RadioGroup value={value} onChange={onChange} variant='secondary' className='w-full text-left'>
			<Label className='mb-1'>Theme</Label>
			{/* On phones it is a row to swipe that reaches the edges of the window. */}
			<div className='flex snap-x gap-3 overflow-x-auto max-sm:-mx-6 max-sm:scroll-px-6 max-sm:px-6 max-sm:pb-2 sm:grid sm:grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))]'>
				{themes.map(themeById).map((theme) => (
					<Radio key={theme.id} value={theme.id} className='mt-0! max-sm:w-40 max-sm:shrink-0 max-sm:snap-start'>
						<Radio.Content className={`flex h-full w-full flex-col items-center gap-2 overflow-hidden rounded-xl border-2 pb-2 text-center text-sm font-semibold transition-colors ${value === theme.id ? "border-accent bg-accent/10" : "border-separator text-muted"}`}>
							<Radio.Control className='sr-only'>
								<Radio.Indicator />
							</Radio.Control>
							<span className='relative h-24 w-full' style={skyStyle(theme)}>
								<GiftScene theme={theme} />
							</span>
							{theme.name}
						</Radio.Content>
					</Radio>
				))}
			</div>
		</RadioGroup>
	);
}
