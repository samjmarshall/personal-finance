import { once } from "~/lib/once";
import { db } from "~/server/db";

import { DrizzleExpensesRepository } from "./expenses.repository";
import { ExpensesService } from "./expenses.service";

export const expensesModule = once(() => ({
	service: new ExpensesService({
		repository: new DrizzleExpensesRepository({ db }),
	}),
}));
