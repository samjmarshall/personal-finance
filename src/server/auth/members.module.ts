import { once } from "~/lib/once";
import { db } from "~/server/db";

import { DrizzleMembersRepository } from "./members.repository";
import { MembersService } from "./members.service";
import { BetterAuthSessionReader } from "./session-reader";

// Members service: other services only, never controllers. Session reader:
// entry points outside tRPC.
export const membersModule = once(() => ({
	service: new MembersService({
		repository: new DrizzleMembersRepository({ db }),
	}),
	sessions: new BetterAuthSessionReader(),
}));
