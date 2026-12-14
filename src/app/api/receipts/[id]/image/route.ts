import { withFlush } from "~/server/observability/sdk/flush";
import { receiptsModule } from "~/server/receipts/receipts.module";

export const GET = withFlush(
	async (
		request: Request,
		ctx: { params: Promise<{ id: string }> },
	): Promise<Response> =>
		receiptsModule().http.image(request, (await ctx.params).id),
);
