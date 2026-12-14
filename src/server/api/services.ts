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
import { receiptsModule } from "~/server/receipts/receipts.module";
import { settingsModule } from "~/server/settings/settings.module";
import { transactionsModule } from "~/server/transactions/transactions.module";

// Built on first use; module factories never throw (adr033).
export const services = once(() => ({
	allowedSenders: allowedSendersModule().service,
	balances: balancesModule().service,
	cashflow: new CashflowService({
		transactions: transactionsModule().service,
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
	duplicateApply: transactionsModule().duplicateApply,
	expenses: expensesModule().service,
	income: incomeModule().service,
	receipts: receiptsModule().service,
	settings: settingsModule().service,
	transactions: transactionsModule().service,
}));

export type Services = ReturnType<typeof services>;
