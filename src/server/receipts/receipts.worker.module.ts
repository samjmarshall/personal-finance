import { env } from "~/env";
import { once } from "~/lib/once";
import { bedrock } from "~/server/aws/bedrock";
import { VercelBlobStore } from "~/server/blob-store/blob-store";
import { categoriesModule } from "~/server/categories/categories.module";
import { db } from "~/server/db";
import { inngest } from "~/server/inngest/client";
import { captureException } from "~/server/observability/errors/posthog";
import { createRootLogger } from "~/server/observability/logging/logger";

import { DrizzleReceiptExtractionRepository } from "./receipt-extraction.repository";
import { ReceiptExtractionService } from "./receipt-extraction.service";
import { ReceiptsInngestController } from "./receipts.inngest.controller";

// Only the extraction worker calls the model, so Bedrock stays out of the tRPC
// and route bundles.
export const receiptsWorkerModule = once(() => ({
	functions: new ReceiptsInngestController({
		inngest,
		service: new ReceiptExtractionService({
			repository: new DrizzleReceiptExtractionRepository({ db }),
			categories: categoriesModule().service,
			blobStore: new VercelBlobStore({ prefix: env.BLOB_PATH_PREFIX }),
			languageModel: bedrock(env.BEDROCK_RECEIPT_MODEL),
			logger: createRootLogger().with({
				domain: "receipts",
				component: "extraction",
			}),
			errorReporter: { captureException },
		}),
	}).functions,
}));
