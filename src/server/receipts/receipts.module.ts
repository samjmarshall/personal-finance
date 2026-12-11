import { receiptUploadPrefix } from "~/domain/receipts";
import { env } from "~/env";
import { membersModule } from "~/server/auth/members.module";
import { VercelBlobStore } from "~/server/blob-store/blob-store";
import { VercelClientUploads } from "~/server/blob-store/client-uploads";
import { categoriesModule } from "~/server/categories/categories.module";
import { db } from "~/server/db";
import { expensesModule } from "~/server/expenses/expenses.module";
import { outboxModule } from "~/server/outbox/outbox.module";
import { transactionsModule } from "~/server/transactions/transactions.module";

import { DrizzleReceiptsRepository } from "./receipts.repository";
import { ReceiptsService } from "./receipts.service";

// One shared instance. Other roots import it; don't rebuild it.
export const receiptsService = new ReceiptsService({
	repository: new DrizzleReceiptsRepository({
		db,
		outbox: outboxModule().service,
	}),
	members: membersModule().service,
	transactions: transactionsModule().service,
	expenses: expensesModule().service,
	categories: categoriesModule().service,
	blobStore: new VercelBlobStore({ prefix: env.BLOB_PATH_PREFIX }),
	uploads: new VercelClientUploads(),
	uploadPathPrefix: receiptUploadPrefix(env.BLOB_PATH_PREFIX),
	posthogUi: { uiHost: env.POSTHOG_UI_HOST, projectId: env.POSTHOG_PROJECT_ID },
});
