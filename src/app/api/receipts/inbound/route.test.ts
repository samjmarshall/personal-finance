import { afterEach, describe, expect, it, vi } from "vitest";
import type {
	LogAttributes,
	Logger,
} from "~/server/observability/logging/logger";
import { flushAfterResponse } from "~/server/observability/sdk/flush.fake";

// The route is a composition root: it asks the email module for its controller and
// delegates. The gate order itself is covered by email.http.controller.test.ts.
const { email, logs } = vi.hoisted(() => ({
	email: {
		http: null as { handle: (request: Request) => Promise<Response> } | null,
	},
	logs: [] as { level: string; msg: string; attrs: LogAttributes }[],
}));
vi.mock("~/server/email/email.module", () => ({ emailModule: () => email }));

vi.mock("~/server/observability/logging/logger", () => {
	const logger = (bound: LogAttributes): Logger => {
		const log =
			(level: string) =>
			(msg: string, attrs: LogAttributes = {}) =>
				logs.push({ level, msg, attrs: { ...bound, ...attrs } });

		return {
			debug: log("debug"),
			info: log("info"),
			warn: log("warn"),
			error: log("error"),
			with: (attrs) => logger({ ...bound, ...attrs }),
		};
	};

	return { createRootLogger: () => logger({}) };
});

vi.mock(
	"~/server/observability/sdk/flush",
	() => import("~/server/observability/sdk/flush.fake"),
);

const { POST } = await import("./route");

const post = () =>
	POST(
		new Request("https://ledger.test/api/receipts/inbound", {
			method: "POST",
			body: "{}",
		}),
	);

afterEach(() => {
	email.http = null;
	logs.length = 0;
	vi.clearAllMocks();
});

describe("POST /api/receipts/inbound", () => {
	describe("when Resend is not configured", () => {
		it("500s and logs email.route.unconfigured", async () => {
			const response = await post();

			expect(response.status).toBe(500);
			expect(logs).toEqual([
				{
					level: "error",
					msg: "Resend credentials are not configured",
					attrs: {
						domain: "email",
						component: "route",
						"event.name": "email.route.unconfigured",
					},
				},
			]);
		});

		// Scheduled before the config gate, so even a refused request drains.
		it("flushes telemetry once", async () => {
			await post();

			expect(flushAfterResponse).toHaveBeenCalledTimes(1);
		});
	});

	describe("when Resend is configured", () => {
		it("delegates the request to the controller and flushes once", async () => {
			const handle = vi.fn(async (_: Request) => new Response("ok"));
			email.http = { handle };

			const response = await post();

			expect(handle).toHaveBeenCalledTimes(1);
			expect(handle.mock.calls[0]?.[0]).toBeInstanceOf(Request);
			await expect(response.text()).resolves.toBe("ok");
			expect(logs).toEqual([]);
			expect(flushAfterResponse).toHaveBeenCalledTimes(1);
		});
	});
});
