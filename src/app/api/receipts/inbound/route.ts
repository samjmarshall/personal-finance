import { emailModule } from "~/server/email/email.module";
import { createRootLogger } from "~/server/observability/logging/logger";
import { withFlush } from "~/server/observability/sdk/flush";

// Attachment bytes are fetched and blobbed inline, because the download URLs
// expire and the frozen `{ receiptId }` payload needs its row to exist before the
// event fires. A mail with several large PDFs can outrun the default budget.
export const maxDuration = 60;

export const POST = withFlush(async (request: Request): Promise<Response> => {
	const http = emailModule().http;

	if (!http) {
		createRootLogger()
			.with({ domain: "email", component: "route" })
			.error("Resend credentials are not configured", {
				"event.name": "email.route.unconfigured",
			});

		return new Response("Not configured", { status: 500 });
	}

	return http.handle(request);
});
