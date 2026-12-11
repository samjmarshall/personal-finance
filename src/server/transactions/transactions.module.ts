import { once } from "~/lib/once";
import { categoriesModule } from "~/server/categories/categories.module";
import { db } from "~/server/db";
import { expensesModule } from "~/server/expenses/expenses.module";
import { inngest } from "~/server/inngest/client";
import { createRootLogger } from "~/server/observability/logging/logger";
import { outboxModule } from "~/server/outbox/outbox.module";

import { DuplicateApplyService } from "./duplicate-apply.service";
import { TransactionsInngestController } from "./transactions.inngest.controller";
import { DrizzleTransactionsRepository } from "./transactions.repository";
import { TransactionsService } from "./transactions.service";

export const transactionsModule = once(() => {
	const repository = new DrizzleTransactionsRepository({
		db,
		outbox: outboxModule().service,
	});
	// One instance for both sides: tRPC starts an Apply, the worker runs it.
	const duplicateApply = new DuplicateApplyService({
		repository,
		logger: createRootLogger().with({
			domain: "transactions",
			component: "apply",
		}),
	});

	return {
		service: new TransactionsService({
			repository,
			expenses: expensesModule().service,
			categories: categoriesModule().service,
		}),
		duplicateApply,
		functions: new TransactionsInngestController({
			inngest,
			service: duplicateApply,
		}).functions,
	};
});
