import { withFlush } from "~/server/observability/sdk/flush";
import { receiptsModule } from "~/server/receipts/receipts.module";

export const POST = withFlush((request: Request) =>
	receiptsModule().http.upload(request),
);
