import { once } from "~/lib/once";
import { allowedSendersModule } from "~/server/allowed-senders/allowed-senders.module";
import { balancesModule } from "~/server/balances/balances.module";
import { cashflowModule } from "~/server/cashflow/cashflow.module";
import { categoriesModule } from "~/server/categories/categories.module";
import { cdrModule } from "~/server/cdr/cdr.module";
import { expensesModule } from "~/server/expenses/expenses.module";
import { incomeModule } from "~/server/income/income.module";
import { receiptsModule } from "~/server/receipts/receipts.module";
import { settingsModule } from "~/server/settings/settings.module";
import { transactionsModule } from "~/server/transactions/transactions.module";

// Built on first use; module factories never throw (adr033).
export const services = once(() => ({
	allowedSenders: allowedSendersModule().service,
	balances: balancesModule().service,
	cashflow: cashflowModule().service,
	categories: categoriesModule().service,
	cdr: cdrModule().service,
	duplicateApply: transactionsModule().duplicateApply,
	expenses: expensesModule().service,
	income: incomeModule().service,
	receipts: receiptsModule().service,
	settings: settingsModule().service,
	transactions: transactionsModule().service,
}));

export type Services = ReturnType<typeof services>;
