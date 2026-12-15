import { env } from "~/env";
import { once } from "~/lib/once";
import { balancesModule } from "~/server/balances/balances.module";
import { db } from "~/server/db";
import { inngest } from "~/server/inngest/client";
import { createRootLogger } from "~/server/observability/logging/logger";
import { outboxModule } from "~/server/outbox/outbox.module";
import { transactionsWorkerModule } from "~/server/transactions/transactions.worker.module";

import { CdrInngestController } from "./cdr.inngest.controller";
import { HttpRedbarkClient } from "./cdr.redbark";
import { DrizzleCdrRepository } from "./cdr.repository";
import { CdrSyncService } from "./cdr-sync.service";

// Only the sync worker talks to the bank feed, so its client stays out of the tRPC bundle.
export const cdrWorkerModule = once(() => ({
	functions: new CdrInngestController({
		inngest,
		service: new CdrSyncService({
			repository: new DrizzleCdrRepository({
				db,
				outbox: outboxModule().service,
			}),
			// No key, no client: the daily sync logs a skip, an import fails.
			redbark: env.REDBARK_API_KEY
				? new HttpRedbarkClient({
						apiKey: env.REDBARK_API_KEY,
						baseUrl: env.REDBARK_API_URL,
					})
				: null,
			transactions: transactionsWorkerModule().reconcile,
			balances: balancesModule().service,
			logger: createRootLogger().with({ domain: "cdr", component: "sync" }),
		}),
	}).functions,
}));
