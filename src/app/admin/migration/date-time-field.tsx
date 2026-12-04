"use client";

import { Calendar, DateField, DatePicker, Description, Label } from "@heroui/react";
import { getLocalTimeZone, parseAbsolute } from "@internationalized/date";

/** A date and time in the admin's local time zone, stored as an ISO instant. */
export default function DateTimeField({ label, description, value, onChange, isDisabled, errorMessage }: { label: string; description?: string; value: string | null; onChange: (value: string | null) => void; isDisabled?: boolean; errorMessage?: string }) {
	const zone = getLocalTimeZone();
	return (
		<DatePicker granularity='minute' hourCycle={24} value={value ? parseAbsolute(value, zone) : null} onChange={(date) => onChange(date ? date.toDate().toISOString() : null)} isDisabled={isDisabled} isInvalid={Boolean(errorMessage)}>
			<Label>{label}</Label>
			<DateField.Group variant='secondary'>
				<DateField.Input>{(segment) => <DateField.Segment segment={segment} />}</DateField.Input>
				<DateField.Suffix>
					<DatePicker.Trigger>
						<DatePicker.TriggerIndicator />
					</DatePicker.Trigger>
				</DateField.Suffix>
			</DateField.Group>
			{errorMessage ? <p className='text-sm text-danger'>{errorMessage}</p> : description ? <Description>{description}</Description> : null}
			<DatePicker.Popover>
				<Calendar>
					<Calendar.Header>
						<Calendar.NavButton slot='previous' />
						<Calendar.Heading />
						<Calendar.NavButton slot='next' />
					</Calendar.Header>
					<Calendar.Grid>
						<Calendar.GridHeader>{(day) => <Calendar.HeaderCell>{day}</Calendar.HeaderCell>}</Calendar.GridHeader>
						<Calendar.GridBody>{(date) => <Calendar.Cell date={date} />}</Calendar.GridBody>
					</Calendar.Grid>
				</Calendar>
			</DatePicker.Popover>
		</DatePicker>
	);
}
