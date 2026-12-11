import { once } from "~/lib/once";
import { db } from "~/server/db";

import { DrizzleIncomeRepository } from "./income.repository";
import { IncomeService } from "./income.service";

export const incomeModule = once(() => ({
	service: new IncomeService({
		repository: new DrizzleIncomeRepository({ db }),
	}),
}));
