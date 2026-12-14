import { describe, expect, it, vi } from "vitest";
import { flushAfterResponse } from "~/server/observability/sdk/flush.fake";

// The route only delegates and flushes; the handshake itself is covered by
// receipts.http.controller.test.ts.
vi.mock(
	"~/server/observability/sdk/flush",
	() => import("~/server/observability/sdk/flush.fake"),
);
const { upload } = vi.hoisted(() => ({
	upload: vi.fn<(request: Request) => Promise<Response>>(
		async () => new Response("ok"),
	),
}));
vi.mock("~/server/receipts/receipts.module", () => ({
	receiptsModule: () => ({ http: { upload } }),
}));

const { POST } = await import("./route");

const post = () =>
	POST(
		new Request("https://ledger.test/api/receipts/upload", {
			method: "POST",
			body: "{}",
		}),
	);

describe("POST /api/receipts/upload", () => {
	it("delegates every request to the module's controller and flushes after each", async () => {
		const first = await post();
		await post();

		expect(upload).toHaveBeenCalledTimes(2);
		expect(upload.mock.calls[0]?.[0]).toBeInstanceOf(Request);
		expect(flushAfterResponse).toHaveBeenCalledTimes(2);
		await expect(first.text()).resolves.toBe("ok");
	});
});
