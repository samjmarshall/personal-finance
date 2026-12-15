import { Resend } from "resend";

import { env } from "~/env";
import { once } from "~/lib/once";
import { allowedSendersModule } from "~/server/allowed-senders/allowed-senders.module";
import { VercelBlobStore } from "~/server/blob-store/blob-store";
import { createRootLogger } from "~/server/observability/logging/logger";
import { receiptsModule } from "~/server/receipts/receipts.module";

import { EmailHttpController } from "./email.http.controller";
import { ResendInboundMailbox } from "./email.mailbox";
import { EmailService } from "./email.service";

export const emailModule = once(() => {
	const apiKey = env.RESEND_API_KEY;
	const webhookSecret = env.RESEND_WEBHOOK_SECRET;

	// Both are optional outside production. `new Resend()` throws without a key,
	// and an empty secret must not verify anything, so the route refuses instead.
	if (!apiKey || !webhookSecret) return { http: null };

	const resend = new Resend(apiKey);
	const logger = createRootLogger().with({ domain: "email" });

	return {
		http: new EmailHttpController({
			resend,
			webhookSecret,
			service: new EmailService({
				allowedSenders: allowedSendersModule().service,
				receipts: receiptsModule().service,
				mailbox: new ResendInboundMailbox({ resend }),
				blobStore: new VercelBlobStore({ prefix: env.BLOB_PATH_PREFIX }),
				logger: logger.with({ component: "service" }),
			}),
			logger: logger.with({ component: "http" }),
		}),
	};
});
