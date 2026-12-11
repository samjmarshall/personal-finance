import { once } from "~/lib/once";
import { db } from "~/server/db";

import { DrizzleSettingsRepository } from "./settings.repository";
import { SettingsService } from "./settings.service";

export const settingsModule = once(() => ({
	service: new SettingsService({
		repository: new DrizzleSettingsRepository({ db }),
	}),
}));
