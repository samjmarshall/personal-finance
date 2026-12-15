import { globSync } from "node:fs";
import { basename } from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

// adr033: building never throws, so all must build with no env and with every integration set.
// Builds only: making a client doesn't connect, so nothing queries.

type ModuleRow = readonly [
	name: string,
	load: () => Promise<() => object>,
	keys: readonly string[],
];

// A new module adds its row.
const MODULES: readonly ModuleRow[] = [
	[
		"outbox",
		() => import("~/server/outbox/outbox.module").then((m) => m.outboxModule),
		["functions", "service"],
	],
	[
		"categories",
		() =>
			import("~/server/categories/categories.module").then(
				(m) => m.categoriesModule,
			),
		["service"],
	],
	[
		"members",
		() => import("~/server/auth/members.module").then((m) => m.membersModule),
		["service", "sessions"],
	],
	[
		"allowed-senders",
		() =>
			import("~/server/allowed-senders/allowed-senders.module").then(
				(m) => m.allowedSendersModule,
			),
		["service"],
	],
	[
		"balances",
		() =>
			import("~/server/balances/balances.module").then((m) => m.balancesModule),
		["service"],
	],
	[
		"expenses",
		() =>
			import("~/server/expenses/expenses.module").then((m) => m.expensesModule),
		["service"],
	],
	[
		"settings",
		() =>
			import("~/server/settings/settings.module").then((m) => m.settingsModule),
		["service"],
	],
	[
		"income",
		() => import("~/server/income/income.module").then((m) => m.incomeModule),
		["service"],
	],
	[
		"transactions",
		() =>
			import("~/server/transactions/transactions.module").then(
				(m) => m.transactionsModule,
			),
		["duplicateApply", "functions", "service"],
	],
	[
		"transactions.worker",
		() =>
			import("~/server/transactions/transactions.worker.module").then(
				(m) => m.transactionsWorkerModule,
			),
		["reconcile"],
	],
	[
		"receipts",
		() =>
			import("~/server/receipts/receipts.module").then((m) => m.receiptsModule),
		["http", "service"],
	],
	[
		"receipts.worker",
		() =>
			import("~/server/receipts/receipts.worker.module").then(
				(m) => m.receiptsWorkerModule,
			),
		["functions"],
	],
	[
		"cdr",
		() => import("~/server/cdr/cdr.module").then((m) => m.cdrModule),
		["service"],
	],
	[
		"cdr.worker",
		() =>
			import("~/server/cdr/cdr.worker.module").then((m) => m.cdrWorkerModule),
		["functions"],
	],
	[
		"email",
		() => import("~/server/email/email.module").then((m) => m.emailModule),
		["http"],
	],
	[
		"cashflow",
		() =>
			import("~/server/cashflow/cashflow.module").then((m) => m.cashflowModule),
		["service"],
	],
];

const SERVICE_KEYS = [
	"allowedSenders",
	"balances",
	"cashflow",
	"categories",
	"cdr",
	"duplicateApply",
	"expenses",
	"income",
	"receipts",
	"settings",
	"transactions",
];

// Mirrors `registry-golden.test.ts`. Importing it from there would run its
// tests a second time.
const FUNCTION_IDS = [
	"cdr-import",
	"cdr-sync",
	"duplicate-apply",
	"outbox-prune",
	"outbox-sweep",
	"process-receipt",
];

const INTEGRATIONS = {
	REDBARK_API_KEY: "rb_test",
	REDBARK_API_URL: "https://redbark.test",
	RESEND_API_KEY: "re_test",
	RESEND_WEBHOOK_SECRET: "whsec_dGVzdA==",
	BLOB_PATH_PREFIX: "local/smoke/",
	// On Vercel with a role, Bedrock swaps its OIDC token for AWS keys.
	VERCEL: "1",
	AWS_ROLE_ARN: "arn:aws:iam::123456789012:role/smoke",
	POSTHOG_PROJECT_ID: "1",
	INNGEST_EVENT_KEY: "evt_test",
};

const ENVS = [
	// Unset explicitly, so a shell export can't fill the "empty" env.
	[
		"empty",
		Object.fromEntries(Object.keys(INTEGRATIONS).map((k) => [k, undefined])),
	],
	["integrations set", INTEGRATIONS],
] as const;

it("has a row for every module file", () => {
	const files = globSync("src/server/*/*.module.ts").map((file) =>
		basename(file, ".module.ts"),
	);
	expect(MODULES.map(([name]) => name).sort()).toEqual(files.sort());
});

describe.each(ENVS)("modules (%s env)", (_, vars) => {
	beforeEach(() => {
		for (const [name, value] of Object.entries(vars)) {
			vi.stubEnv(name, value);
		}

		// `~/env` is read at import, so each test needs a fresh module graph.
		vi.resetModules();
	});

	it("reads this env, not an earlier test's", async () => {
		const { env } = await import("~/env");
		expect({
			RESEND_API_KEY: env.RESEND_API_KEY,
			REDBARK_API_KEY: env.REDBARK_API_KEY,
		}).toEqual({
			RESEND_API_KEY: vars.RESEND_API_KEY,
			REDBARK_API_KEY: vars.REDBARK_API_KEY,
		});
	});

	for (const [name, load, keys] of MODULES) {
		it(`builds ${name} with exactly its keys`, async () => {
			const factory = await load();
			expect(Object.keys(factory()).sort()).toEqual([...keys].sort());
		});
	}

	it(`builds email's http only when Resend is configured`, async () => {
		const { emailModule } = await import("~/server/email/email.module");
		expect(emailModule().http === null).toBe(vars.RESEND_API_KEY === undefined);
	});

	it("builds every service", async () => {
		const { services } = await import("~/server/api/services");
		expect(Object.keys(services()).sort()).toEqual(SERVICE_KEYS);
	});

	it("builds every worker function", async () => {
		const { functions } = await import("~/server/inngest/functions");
		expect(functions.map((fn) => fn.id()).sort()).toEqual(FUNCTION_IDS);
	});
});
