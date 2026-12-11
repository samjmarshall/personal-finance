import { categoriesModule } from "~/server/categories/categories.module";
import { db } from "~/server/db";
import { expensesModule } from "~/server/expenses/expenses.module";
import { outboxModule } from "~/server/outbox/outbox.module";

import { DrizzleTransactionsRepository } from "./transactions.repository";
import { TransactionsService } from "./transactions.service";

export const transactionsService = new TransactionsService({
	repository: new DrizzleTransactionsRepository({
		db,
		outbox: outboxModule().service,
	}),
	expenses: expensesModule().service,
	categories: categoriesModule().service,
});
