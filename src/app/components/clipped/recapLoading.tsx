import type { ReactNode } from "react";
import Logo from "@components/logo";
import styles from "./clipped.module.css";

export function RecapScreen({ children }: { children: ReactNode }) {
	return <main className='fixed inset-0 flex flex-col items-center justify-center gap-5 bg-background p-6 text-center text-foreground'>{children}</main>;
}

export default function RecapLoading() {
	return (
		<RecapScreen>
			<Logo size={56} aria-hidden='true' />
			<p role='status'>Going through the year</p>
			<span className='relative block h-2 w-56 overflow-hidden rounded-sm bg-default'>
				<span className={`absolute inset-y-0 left-0 w-1/3 rounded-sm bg-accent ${styles.loadingBar}`} />
			</span>
		</RecapScreen>
	);
}
