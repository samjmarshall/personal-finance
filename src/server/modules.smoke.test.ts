import { beforeEach, describe, expect, it, vi } from "vitest";

// adr033: module factories never throw, so every module, `services()` and the
// worker `functions` must build with no env and with every integration set.
// Nothing here queries: building a client doesn't connect.

type ModuleRow = readonly [
	name: string,
	load: () => Promise<() => object>,
	keys: readonly string[],
];

// Each domain's migration adds its row.
const MODULES: readonly ModuleRow[] = [];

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
};

const ENVS = [
	// Unset explicitly, so a shell export can't fill the "empty" env.
	[
		"empty",
		Object.fromEntries(Object.keys(INTEGRATIONS).map((k) => [k, undefined])),
	],
	["integrations set", INTEGRATIONS],
] as const;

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

	it("builds every service", async () => {
		const { services } = await import("~/server/api/services");
		expect(Object.keys(services()).sort()).toEqual(SERVICE_KEYS);
	});

	it("builds every worker function", async () => {
		const { functions } = await import("~/server/inngest/functions");
		expect(functions.map((fn) => fn.id()).sort()).toEqual(FUNCTION_IDS);
	});
});
