import { once } from "~/lib/once";
import { balancesModule } from "~/server/balances/balances.module";
import { expensesModule } from "~/server/expenses/expenses.module";
import { incomeModule } from "~/server/income/income.module";
import { settingsModule } from "~/server/settings/settings.module";
import { transactionsModule } from "~/server/transactions/transactions.module";

import { CashflowService } from "./cashflow.service";

export const cashflowModule = once(() => ({
	service: new CashflowService({
		transactions: transactionsModule().service,
		expenses: expensesModule().service,
		income: incomeModule().service,
		settings: settingsModule().service,
		balances: balancesModule().service,
	}),
}));
