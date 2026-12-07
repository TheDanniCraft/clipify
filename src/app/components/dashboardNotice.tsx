"use client";

import { createContext, type ReactNode } from "react";

/** An account-wide notice that the dashboard navbar shows as a strip under the top bar. */
export const DashboardNoticeContext = createContext<ReactNode>(null);

export default function DashboardNoticeProvider({ notice, children }: { notice: ReactNode; children: ReactNode }) {
	return <DashboardNoticeContext.Provider value={notice}>{children}</DashboardNoticeContext.Provider>;
}
