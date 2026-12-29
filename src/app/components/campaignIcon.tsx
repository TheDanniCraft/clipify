import Image from "next/image";

/** The emoji or the drawing of a campaign. The class sets the text size, and both follow it. */
export default function CampaignIcon({ icon, className = "" }: { icon: string | null; className?: string }) {
	if (!icon) return null;
	return (
		<span aria-hidden='true' className={`inline-flex shrink-0 leading-none ${className}`}>
			{icon.startsWith("data:") ? <Image unoptimized src={icon} alt='' width={48} height={48} className='size-[1.25em]' /> : icon}
		</span>
	);
}
