import { beforeEach, describe, expect, it, vi } from "vitest";

// Vitest skips env validation, so turn it back on: a bad secret must fail the build.
async function loadEnvWith(webhookSecret: string) {
	vi.stubEnv("SKIP_ENV_VALIDATION", "");
	vi.stubEnv("VERCEL", undefined);
	vi.stubEnv("DATABASE_URL", "postgres://user@localhost:5432/db");
	vi.stubEnv("RESEND_WEBHOOK_SECRET", webhookSecret);

	return (await import("./env")).env;
}

describe("env RESEND_WEBHOOK_SECRET", () => {
	beforeEach(() => {
		// `./env` validates at import, so each test needs a fresh module graph.
		vi.resetModules();
		vi.spyOn(console, "error").mockImplementation(() => {});
	});

	it("rejects a secret the verifier can't decode", async () => {
		await expect(loadEnvWith("whsec_ab-_")).rejects.toThrow(
			"Invalid environment variables",
		);
	});

	// A dashboard paste can carry a newline the verifier ignores.
	it("trims surrounding whitespace before checking", async () => {
		const env = await loadEnvWith(" whsec_dGVzdA==\n");

		expect(env.RESEND_WEBHOOK_SECRET).toBe("whsec_dGVzdA==");
	});
});
