import { env } from "~/env";
import { once } from "~/lib/once";
import { bedrock } from "~/server/aws/bedrock";
import { db } from "~/server/db";
import { createRootLogger } from "~/server/observability/logging/logger";
import { outboxModule } from "~/server/outbox/outbox.module";

import { TransactionReconcileService } from "./transaction-reconcile.service";
import { DrizzleTransactionsRepository } from "./transactions.repository";

// Only the cdr sync worker reconciles, so Bedrock stays out of the tRPC bundle.
export const transactionsWorkerModule = once(() => ({
	reconcile: new TransactionReconcileService({
		repository: new DrizzleTransactionsRepository({
			db,
			outbox: outboxModule().service,
		}),
		// The only place reconcile is bound to Bedrock (bedrock-invocation.md).
		embeddingModel: bedrock.embedding(env.BEDROCK_EMBEDDING_MODEL),
		logger: createRootLogger().with({
			domain: "transactions",
			component: "reconcile",
		}),
	}),
}));
