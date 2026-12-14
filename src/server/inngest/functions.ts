import { cdrWorkerModule } from "~/server/cdr/cdr.worker.module";
import { outboxModule } from "~/server/outbox/outbox.module";
import { receiptsWorkerModule } from "~/server/receipts/receipts.worker.module";
import { transactionsModule } from "~/server/transactions/transactions.module";

// Worker root: Inngest reads cron/event triggers from this array.
export const functions = [
	...outboxModule().functions,
	...transactionsModule().functions,
	...receiptsWorkerModule().functions,
	...cdrWorkerModule().functions,
];
