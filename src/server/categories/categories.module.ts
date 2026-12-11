import { once } from "~/lib/once";
import { db } from "~/server/db";

import { DrizzleCategoriesRepository } from "./categories.repository";
import { CategoriesService } from "./categories.service";

export const categoriesModule = once(() => ({
	service: new CategoriesService({
		repository: new DrizzleCategoriesRepository({ db }),
	}),
}));
