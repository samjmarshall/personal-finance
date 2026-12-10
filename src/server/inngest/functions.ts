import { env } from "~/env";
import { bedrock } from "~/server/aws/bedrock";
import { balancesModule } from "~/server/balances/balances.module";
import { VercelBlobStore } from "~/server/blob-store/blob-store";
import { categoriesModule } from "~/server/categories/categories.module";
import { CdrInngestController } from "~/server/cdr/cdr.inngest.controller";
import { HttpRedbarkClient } from "~/server/cdr/cdr.redbark";
import { DrizzleCdrRepository } from "~/server/cdr/cdr.repository";
import { CdrSyncService } from "~/server/cdr/cdr-sync.service";
import { db } from "~/server/db";
import { captureException } from "~/server/observability/errors/posthog";
import { createRootLogger } from "~/server/observability/logging/logger";
import { outboxModule } from "~/server/outbox/outbox.module";
import { DrizzleReceiptExtractionRepository } from "~/server/receipts/receipt-extraction.repository";
import { ReceiptExtractionService } from "~/server/receipts/receipt-extraction.service";
import { ReceiptsInngestController } from "~/server/receipts/receipts.inngest.controller";
import { duplicateApplyService } from "~/server/transactions/duplicate-apply.module";
import { TransactionReconcileService } from "~/server/transactions/transaction-reconcile.service";
import { TransactionsInngestController } from "~/server/transactions/transactions.inngest.controller";
import { DrizzleTransactionsRepository } from "~/server/transactions/transactions.repository";

import { inngest } from "./client";

// Composition root: every tier built once with the real db + client. The route
// handler (src/app/api/inngest/route.ts) serves this array; Inngest discovers each
// function's cron/event triggers from it. Migrated domains (adr033) bring their
// own `functions` and services from their modules rather than being built here.
const receiptExtractionService = new ReceiptExtractionService({
	repository: new DrizzleReceiptExtractionRepository({ db }),
	categories: categoriesModule().service,
	blobStore: new VercelBlobStore({ prefix: env.BLOB_PATH_PREFIX }),
	// The only place the receipts tier is bound to Bedrock; the service stays
	// provider-agnostic behind `languageModel` (bedrock-invocation.md).
	languageModel: bedrock(env.BEDROCK_RECEIPT_MODEL),
	logger: createRootLogger().with({ domain: "receipts", component: "service" }),
	errorReporter: { captureException },
});
const receiptsController = new ReceiptsInngestController({
	inngest,
	service: receiptExtractionService,
});

const transactionsRepository = new DrizzleTransactionsRepository({
	db,
	outbox: outboxModule().service,
});

// An unset key builds no client, so the daily run is a logged no-op.
const cdrSyncService = new CdrSyncService({
	repository: new DrizzleCdrRepository({ db, outbox: outboxModule().service }),
	redbark: env.REDBARK_API_KEY
		? new HttpRedbarkClient({
				apiKey: env.REDBARK_API_KEY,
				baseUrl: env.REDBARK_API_URL,
			})
		: null,
	transactions: new TransactionReconcileService({
		repository: transactionsRepository,
		embeddingModel: bedrock.embedding(env.BEDROCK_EMBEDDING_MODEL),
		logger: createRootLogger().with({
			domain: "transactions",
			component: "reconcile",
		}),
	}),
	balances: balancesModule().service,
	logger: createRootLogger().with({ domain: "cdr", component: "sync" }),
});
const cdrController = new CdrInngestController({
	inngest,
	service: cdrSyncService,
});

const transactionsController = new TransactionsInngestController({
	inngest,
	service: duplicateApplyService,
});

export const functions = [
	...outboxModule().functions,
	...receiptsController.functions,
	...cdrController.functions,
	...transactionsController.functions,
];
