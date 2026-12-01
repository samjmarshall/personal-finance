import { BetterAuthSessionReader } from "~/server/auth/session-reader";
import { createRootLogger } from "~/server/observability/logging/logger";
import { withFlush } from "~/server/observability/sdk/flush";
import { ReceiptsHttpController } from "~/server/receipts/receipts.http.controller";
import { receiptsService } from "~/server/receipts/receipts.module";

// Composition root for the sandboxed e-receipt body (adr019). The controller is
// built on first request, like the other route roots; the shared service comes
// from its module.
let controller: ReceiptsHttpController | null = null;

function compose(): ReceiptsHttpController {
	controller ??= new ReceiptsHttpController({
		service: receiptsService,
		sessions: new BetterAuthSessionReader(),
		logger: createRootLogger().with({
			domain: "receipts",
			component: "html-route",
		}),
	});

	return controller;
}

export const GET = withFlush(
	async (
		request: Request,
		ctx: { params: Promise<{ id: string }> },
	): Promise<Response> => compose().html(request, (await ctx.params).id),
);
