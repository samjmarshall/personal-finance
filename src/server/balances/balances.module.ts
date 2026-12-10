import { once } from "~/lib/once";
import { db } from "~/server/db";

import { DrizzleBalancesRepository } from "./balances.repository";
import { BalancesService } from "./balances.service";

export const balancesModule = once(() => ({
	service: new BalancesService({
		repository: new DrizzleBalancesRepository({ db }),
	}),
}));
