import { describe, expect, it, vi } from "vitest";

const { getSession, configLoads } = vi.hoisted(() => ({
	getSession:
		vi.fn<
			(opts: { headers: Headers }) => Promise<{ user: { id: string } } | null>
		>(),
	configLoads: { count: 0 },
}));
vi.mock("./config", () => {
	configLoads.count += 1;

	return { auth: { api: { getSession } } };
});

const { BetterAuthSessionReader } = await import("./session-reader");
const configLoadsAtImport = configLoads.count;

describe("BetterAuthSessionReader.memberId", () => {
	// The inbound webhook imports this file but never reads a session, so loading
	// auth at import would boot it on every cold start for nothing.
	it("does not load the auth config at import", () => {
		expect(configLoadsAtImport).toBe(0);
	});

	it("returns the signed-in member's id, reading the headers it was given", async () => {
		getSession.mockResolvedValue({ user: { id: "member-1" } });
		const headers = new Headers({ cookie: "session=abc" });

		await expect(new BetterAuthSessionReader().memberId(headers)).resolves.toBe(
			"member-1",
		);
		expect(getSession).toHaveBeenCalledWith({ headers });
	});

	it("returns undefined when signed out", async () => {
		getSession.mockResolvedValue(null);

		await expect(
			new BetterAuthSessionReader().memberId(new Headers()),
		).resolves.toBeUndefined();
	});
});
