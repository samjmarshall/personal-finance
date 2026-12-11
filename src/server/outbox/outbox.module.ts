import { once } from "~/lib/once";
import { db } from "~/server/db";
import { inngest } from "~/server/inngest/client";
import { createRootLogger } from "~/server/observability/logging/logger";

import { OutboxInngestController } from "./outbox.inngest.controller";
import { DrizzleOutboxRepository } from "./outbox.repository";
import { OutboxService } from "./outbox.service";

// Repos that emit events save through this, so a row and its event commit
// together. Also owns the resend and cleanup crons.
export const outboxModule = once(() => {
	const service = new OutboxService({
		repository: new DrizzleOutboxRepository({ db }),
		inngest,
		logger: createRootLogger().with({ domain: "outbox", component: "service" }),
	});

	return {
		service,
		functions: new OutboxInngestController({ inngest, service }).functions,
	};
});
