import { createHmac } from "node:crypto";
import { Resend } from "resend";
import { describe, expect, it } from "vitest";
import { WEBHOOK_SECRET_PATTERN } from "./webhook-secret";

const resend = new Resend("re_test");

// Signs as Svix does, then asks the real verifier, so the pattern can't drift from it.
function verifies(secret: string): boolean {
	const id = "msg_1";
	const timestamp = String(Math.floor(Date.now() / 1000));
	const payload = '{"type":"email.received"}';
	const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
	const signature = createHmac("sha256", key)
		.update(`${id}.${timestamp}.${payload}`)
		.digest("base64");

	try {
		resend.webhooks.verify({
			payload,
			headers: { id, timestamp, signature: `v1,${signature}` },
			webhookSecret: secret,
		});

		return true;
	} catch {
		return false;
	}
}

describe("WEBHOOK_SECRET_PATTERN", () => {
	it.each([
		["the smoke secret", "whsec_dGVzdA=="],
		["the test secret", "whsec_test"],
		["an unpadded body", "whsec_dGVzdA"],
		["a 3-char body", "whsec_abc"],
		["a 1-char body", "whsec_a"],
		["an empty body", "whsec_"],
		["url-safe chars", "whsec_ab-_"],
		["three trailing =", "whsec_dGVzdA==="],
	])("agrees with the verifier on %s", (_, secret) => {
		expect(WEBHOOK_SECRET_PATTERN.test(secret)).toBe(verifies(secret));
	});

	// Stricter than the verifier on purpose: Resend always issues the prefix.
	it("rejects an unprefixed secret the verifier would take", () => {
		expect(verifies("dGVzdA==")).toBe(true);
		expect(WEBHOOK_SECRET_PATTERN.test("dGVzdA==")).toBe(false);
	});
});
