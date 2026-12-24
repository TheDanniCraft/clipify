"use client";

import { Label, Radio, RadioGroup } from "@heroui/react";
import { GIFT_THEMES, type GiftTheme } from "@lib/giftThemes";

/** A row of tiles where one is chosen. */
export function TilePicker({ label, value, onChange, tiles }: { label: string; value: string; onChange: (value: string) => void; tiles: { value: string; name: string }[] }) {
	return (
		<RadioGroup value={value} onChange={onChange} variant='secondary' className='w-full text-left'>
			<Label>{label}</Label>
			<div className={`grid gap-2 sm:gap-3 ${tiles.length === 2 ? "grid-cols-2" : "grid-cols-3"}`}>
				{tiles.map((tile) => (
					<Radio key={tile.value} value={tile.value} className='mt-0!'>
						<Radio.Content className={`flex h-14 w-full items-center justify-center rounded-xl border-2 text-center font-semibold transition-colors ${value === tile.value ? "border-accent bg-accent/10" : "border-separator text-muted"}`}>
							<Radio.Control className='sr-only'>
								<Radio.Indicator />
							</Radio.Control>
							{tile.name}
						</Radio.Content>
					</Radio>
				))}
			</div>
		</RadioGroup>
	);
}

/** Lets the sender choose how the present looks. With only one theme there is nothing to choose. */
export default function GiftThemePicker({ themes, value, onChange }: { themes: GiftTheme[]; value: GiftTheme; onChange: (theme: GiftTheme) => void }) {
	if (themes.length < 2) return null;
	return <TilePicker label='Theme' value={value} onChange={(theme) => onChange(theme as GiftTheme)} tiles={themes.map((theme) => ({ value: theme, name: GIFT_THEMES[theme].name }))} />;
}
