/** Previews run production builds, so NODE_ENV only decides when APP_ENV is missing. */
export function isProductionEnvironment(environment: Readonly<Record<string, string | undefined>> = process.env) {
	const name = environment.APP_ENV ?? (environment.NODE_ENV === "production" ? "production" : "development");
	return name === "production" || name === "prod";
}
