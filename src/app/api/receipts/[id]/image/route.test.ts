import { describe, expect, it, vi } from "vitest";
import { flushAfterResponse } from "~/server/observability/sdk/flush.fake";

// The route only delegates and flushes. The access gates are tested in the
// controller's own test.
vi.mock(
	"~/server/observability/sdk/flush",
	() => import("~/server/observability/sdk/flush.fake"),
);
const { image } = vi.hoisted(() => ({
	image: vi.fn<(request: Request, id: string) => Promise<Response>>(
		async () => new Response("ok"),
	),
}));
vi.mock("~/server/receipts/receipts.module", () => ({
	receiptsModule: () => ({ http: { image } }),
}));

const { GET } = await import("./route");

const call = (id: string) =>
	GET(new Request(`https://ledger.test/api/receipts/${id}/image`), {
		params: Promise.resolve({ id }),
	});

describe("GET /api/receipts/[id]/image", () => {
	it("delegates each request with its id to the module's controller, and flushes after each", async () => {
		const first = await call("3");
		await call("4");

		expect(image).toHaveBeenCalledTimes(2);
		expect(flushAfterResponse).toHaveBeenCalledTimes(2);
		expect(image.mock.calls[0]?.[0]).toBeInstanceOf(Request);
		expect(image.mock.calls.map(([, id]) => id)).toEqual(["3", "4"]);
		await expect(first.text()).resolves.toBe("ok");
	});
});
