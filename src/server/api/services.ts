import { once } from "~/lib/once";
import { allowedSendersModule } from "~/server/allowed-senders/allowed-senders.module";
import { balancesModule } from "~/server/balances/balances.module";
import { CashflowService } from "~/server/cashflow/cashflow.service";
import { categoriesModule } from "~/server/categories/categories.module";
import { DrizzleCdrRepository } from "~/server/cdr/cdr.repository";
import { CdrService } from "~/server/cdr/cdr.service";
import { db } from "~/server/db";
import { expensesModule } from "~/server/expenses/expenses.module";
import { incomeModule } from "~/server/income/income.module";
import { outboxModule } from "~/server/outbox/outbox.module";
import { receiptsService } from "~/server/receipts/receipts.module";
import { settingsModule } from "~/server/settings/settings.module";
import { duplicateApplyService } from "~/server/transactions/duplicate-apply.module";
import { transactionsService } from "~/server/transactions/transactions.module";

// Built on first use; module factories never throw (adr033).
export const services = once(() => ({
	allowedSenders: allowedSendersModule().service,
	balances: balancesModule().service,
	cashflow: new CashflowService({
		transactions: transactionsService,
		expenses: expensesModule().service,
		income: incomeModule().service,
		settings: settingsModule().service,
		balances: balancesModule().service,
	}),
	categories: categoriesModule().service,
	cdr: new CdrService({
		repository: new DrizzleCdrRepository({
			db,
			outbox: outboxModule().service,
		}),
	}),
	duplicateApply: duplicateApplyService,
	expenses: expensesModule().service,
	income: incomeModule().service,
	receipts: receiptsService,
	settings: settingsModule().service,
	transactions: transactionsService,
}));

export type Services = ReturnType<typeof services>;
