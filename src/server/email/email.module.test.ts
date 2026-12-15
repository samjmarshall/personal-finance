import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const API_KEY = "re_test";
const SECRET = "whsec_dGVzdA==";

// Signs as Svix does, so only a controller holding this secret accepts it.
function signed(payload: string): Request {
	const id = "msg_1";
	const timestamp = String(Math.floor(Date.now() / 1000));
	const signature = createHmac(
		"sha256",
		Buffer.from(SECRET.replace(/^whsec_/, ""), "base64"),
	)
		.update(`${id}.${timestamp}.${payload}`)
		.digest("base64");

	return new Request("https://example.test/api/receipts/inbound", {
		method: "POST",
		body: payload,
		headers: {
			"svix-id": id,
			"svix-timestamp": timestamp,
			"svix-signature": `v1,${signature}`,
		},
	});
}

describe("emailModule", () => {
	beforeEach(() => {
		// `~/env` is read at import, so each test needs a fresh module graph.
		vi.resetModules();
	});

	it.each([
		["RESEND_API_KEY", API_KEY, "RESEND_WEBHOOK_SECRET"],
		["RESEND_WEBHOOK_SECRET", SECRET, "RESEND_API_KEY"],
	])("has no http when only %s is set", async (set, value, unset) => {
		vi.stubEnv(set, value);
		vi.stubEnv(unset, undefined);

		const { emailModule } = await import("./email.module");

		expect(emailModule().http).toBeNull();
	});

	// A non-receipt event is acknowledged without reaching the service, so a 200
	// proves the configured secret is the one checking signatures.
	it("verifies requests with the configured webhook secret", async () => {
		vi.stubEnv("RESEND_API_KEY", API_KEY);
		vi.stubEnv("RESEND_WEBHOOK_SECRET", SECRET);

		const { emailModule } = await import("./email.module");
		const response = await emailModule().http?.handle(
			signed(
				'{"type":"email.sent","created_at":"2026-01-01T00:00:00Z","data":{}}',
			),
		);

		expect(response?.status).toBe(200);
	});
});
