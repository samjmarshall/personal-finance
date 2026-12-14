import { env } from "~/env";
import { balancesModule } from "~/server/balances/balances.module";
import { CdrInngestController } from "~/server/cdr/cdr.inngest.controller";
import { HttpRedbarkClient } from "~/server/cdr/cdr.redbark";
import { DrizzleCdrRepository } from "~/server/cdr/cdr.repository";
import { CdrSyncService } from "~/server/cdr/cdr-sync.service";
import { db } from "~/server/db";
import { createRootLogger } from "~/server/observability/logging/logger";
import { outboxModule } from "~/server/outbox/outbox.module";
import { receiptsWorkerModule } from "~/server/receipts/receipts.worker.module";
import { transactionsModule } from "~/server/transactions/transactions.module";
import { transactionsWorkerModule } from "~/server/transactions/transactions.worker.module";

import { inngest } from "./client";

// Worker root: Inngest reads cron/event triggers from this array. Migrated
// domains (adr033) come from their own modules, not built here.

// An unset key builds no client, so the daily run is a logged no-op.
const cdrSyncService = new CdrSyncService({
	repository: new DrizzleCdrRepository({ db, outbox: outboxModule().service }),
	redbark: env.REDBARK_API_KEY
		? new HttpRedbarkClient({
				apiKey: env.REDBARK_API_KEY,
				baseUrl: env.REDBARK_API_URL,
			})
		: null,
	transactions: transactionsWorkerModule().reconcile,
	balances: balancesModule().service,
	logger: createRootLogger().with({ domain: "cdr", component: "sync" }),
});
const cdrController = new CdrInngestController({
	inngest,
	service: cdrSyncService,
});

export const functions = [
	...outboxModule().functions,
	...receiptsWorkerModule().functions,
	...cdrController.functions,
	...transactionsModule().functions,
];
