/** The signed-in member behind a request, for entry points that sit outside tRPC. */
export interface SessionReader {
	memberId(headers: Headers): Promise<string | undefined>;
}

export class BetterAuthSessionReader implements SessionReader {
	async memberId(headers: Headers): Promise<string | undefined> {
		// Loaded on first read, so importing the members module doesn't boot auth.
		const { auth } = await import("./config");
		const session = await auth.api.getSession({ headers });

		return session?.user.id;
	}
}
