import { once } from "~/lib/once";
import { db } from "~/server/db";
import { outboxModule } from "~/server/outbox/outbox.module";

import { DrizzleCdrRepository } from "./cdr.repository";
import { CdrService } from "./cdr.service";

export const cdrModule = once(() => ({
	service: new CdrService({
		repository: new DrizzleCdrRepository({
			db,
			outbox: outboxModule().service,
		}),
	}),
}));
