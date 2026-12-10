import { once } from "~/lib/once";
import { membersModule } from "~/server/auth/members.module";
import { db } from "~/server/db";

import { DrizzleAllowedSendersRepository } from "./allowed-senders.repository";
import { AllowedSendersService } from "./allowed-senders.service";

export const allowedSendersModule = once(() => ({
	service: new AllowedSendersService({
		repository: new DrizzleAllowedSendersRepository({ db }),
		members: membersModule().service,
	}),
}));
