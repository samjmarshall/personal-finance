import { existsSync, globSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { describe, expect, it } from "vitest";

// adr022: tables only via their own service. adr033: domains only via their module.
// Reads import text, not runtime, so it misses raw SQL on a foreign table or a barrel re-export.

const RULES = {
	1: "a service or repository imports another domain's schema",
	3: "an entry point does data access",
	4: "the relational db.query API reaches every domain's tables",
	5: "a non-composition-root imports a shared module instance",
	6: "a file outside src/server/blob-store/ imports @vercel/blob",
	7: "a route method is not wrapped in withFlush",
	8: "a service, repository, controller or domain adapter imports the env",
	9: "a file other than the worker root or a worker module imports a worker module",
	10: "a file other than a worker module imports an AWS provider, or src/server/aws/ leaks its SDK",
	11: "a file reaches into another domain other than through its module",
	12: "a domain has no module",
} as const;

type Rule = keyof typeof RULES;

interface Violation {
	rule: Rule;
	file: string;
	line: number;
	specifier: string;
}

const WORKER_ROOT = "src/server/inngest/functions.ts";

const COMPOSITION_ROOTS = ["src/server/api/services.ts", WORKER_ROOT];

// A domain is a folder with a service.
const DOMAINS = [
	...new Set(
		globSync("src/server/*/*.service.ts").map((file) =>
			basename(dirname(file)),
		),
	),
].sort();

// The better-auth server and browser instances are the app's session gate, not domain tiers.
const AUTH_INSTANCE = ["src/server/auth/server", "src/server/auth/client"];
// That instance reads its own config, as the db and Inngest clients do.
const AUTH_CONFIG = "src/server/auth/config.ts";

const EXEMPT = [
	// Merges every domain's schema into `db`.
	"src/server/db/index.ts",
	// A system probe with no domain rules: it only runs `select 1`.
	"src/app/api/health/route.ts",
];

// Shrink-only: each migration step deletes the entries it clears.
const TODO: string[] = [
	"10 src/server/inngest/functions.ts → ~/server/aws/bedrock",
	"11 src/server/api/services.ts → ~/server/cashflow/cashflow.service",
	"11 src/server/api/services.ts → ~/server/cdr/cdr.repository",
	"11 src/server/api/services.ts → ~/server/cdr/cdr.service",
	"11 src/server/api/services.ts → ~/server/income/income.repository",
	"11 src/server/api/services.ts → ~/server/income/income.service",
	"11 src/server/api/services.ts → ~/server/settings/settings.repository",
	"11 src/server/api/services.ts → ~/server/settings/settings.service",
	"11 src/server/inngest/functions.ts → ~/server/cdr/cdr.inngest.controller",
	"11 src/server/inngest/functions.ts → ~/server/cdr/cdr.redbark",
	"11 src/server/inngest/functions.ts → ~/server/cdr/cdr.repository",
	"11 src/server/inngest/functions.ts → ~/server/cdr/cdr-sync.service",
	"11 src/server/inngest/functions.ts → ~/server/outbox/outbox.inngest.controller",
	"11 src/server/inngest/functions.ts → ~/server/receipts/receipt-extraction.repository",
	"11 src/server/inngest/functions.ts → ~/server/receipts/receipt-extraction.service",
	"11 src/server/inngest/functions.ts → ~/server/receipts/receipts.inngest.controller",
	"11 src/server/inngest/functions.ts → ~/server/transactions/transaction-reconcile.service",
	"11 src/server/inngest/functions.ts → ~/server/transactions/transactions.inngest.controller",
	"11 src/server/inngest/functions.ts → ~/server/transactions/transactions.repository",
	"11 src/app/api/receipts/upload/route.ts → ~/server/auth/session-reader",
	"11 src/app/api/receipts/upload/route.ts → ~/server/receipts/receipts.http.controller",
	"11 src/app/api/receipts/[id]/image/route.ts → ~/server/auth/session-reader",
	"11 src/app/api/receipts/[id]/image/route.ts → ~/server/receipts/receipts.http.controller",
	"11 src/app/api/receipts/[id]/html/route.ts → ~/server/auth/session-reader",
	"11 src/app/api/receipts/[id]/html/route.ts → ~/server/receipts/receipts.http.controller",
	"11 src/app/api/receipts/inbound/route.ts → ~/server/email/email.http.controller",
	"11 src/app/api/receipts/inbound/route.ts → ~/server/email/email.mailbox",
	"11 src/app/api/receipts/inbound/route.ts → ~/server/email/email.service",
	"12 src/server/cashflow → *.module.ts",
	"12 src/server/cdr → *.module.ts",
	"12 src/server/email → *.module.ts",
	"12 src/server/income → *.module.ts",
	"12 src/server/settings → *.module.ts",
];

// Also catches `from "…"` inside comments; a false hit fails loudly, a strict
// parse could miss a real one.
const SPECIFIER = /\b(?:from|import)\s*\(?\s*["']([^"']+)["']/g;
// Whole type-only imports. An inline `{ type A }` still loads its module, so it isn't one.
// Line-start only, so "import type" in a comment can't swallow the next import.
const TYPE_IMPORT = /^[ \t]*import\s+type\b[^;]*?\bfrom\s*["'][^"']+["']/gm;
const RELATIONAL_QUERY = /\.query\.[A-Za-z_$][\w$]*/g;

const lineAt = (source: string, offset: number) =>
	source.slice(0, offset).split("\n").length;

const domainOf = (path: string) => path.match(/^src\/server\/([^/]+)\//)?.[1];

const resolve = (file: string, specifier: string) => {
	let path = specifier;

	if (specifier.startsWith("~/")) path = `src/${specifier.slice(2)}`;
	if (specifier.startsWith(".")) path = join(dirname(file), specifier);

	// `…/db/index` is the same module as `…/db`.
	return path.replace(/\/index$/, "");
};

const isCompositionRoot = (file: string) =>
	COMPOSITION_ROOTS.includes(file) ||
	file.endsWith(".module.ts") ||
	basename(file) === "route.ts";

const isWorkerModule = (file: string) => file.endsWith(".worker.module.ts");

const readsConfigFromDeps = (file: string) => {
	const domain = domainOf(file);
	const inDomain = domain !== undefined && DOMAINS.includes(domain);

	return (
		/\.(service|repository|controller)\.ts$/.test(file) ||
		(inDomain && !file.endsWith(".module.ts") && file !== AUTH_CONFIG)
	);
};

const isDrizzle = (specifier: string) =>
	specifier === "drizzle-orm" || specifier.startsWith("drizzle-orm/");

const isAwsSdk = (specifier: string) =>
	specifier === "@ai-sdk/amazon-bedrock" ||
	specifier === "@vercel/oidc-aws-credentials-provider" ||
	specifier.startsWith("@aws-sdk/");

function crossesDomain(
	file: string,
	target: string,
	typeOnly: boolean,
): boolean {
	const domain = domainOf(target);

	if (!(domain && DOMAINS.includes(domain)) || domain === domainOf(file)) {
		return false;
	}

	if (AUTH_INSTANCE.includes(target)) return false;

	// The tRPC root merges every domain's router.
	if (
		file === "src/server/api/root.ts" &&
		target.endsWith(".trpc.controller")
	) {
		return false;
	}

	// Tables and their access stay private, even as types.
	if (target.endsWith(".schema") || target.endsWith(".repository")) {
		return true;
	}

	return !typeOnly && !target.endsWith(".module");
}

function ruleBroken(
	file: string,
	specifier: string,
	typeOnly = false,
): Rule | undefined {
	// adr028: the adapter's prefix guard is the only thing keeping a branch off
	// production's files, so nothing may reach `put` / `del` around it.
	if (
		specifier === "@vercel/blob" &&
		!file.startsWith("src/server/blob-store/")
	) {
		return 6;
	}

	const target = resolve(file, specifier);
	const crossDomain = domainOf(target) !== domainOf(file);
	const isSchema = target.endsWith(".schema");

	if (/\.(service|repository)\.ts$/.test(file) && isSchema && crossDomain) {
		return 1;
	}

	// Before rule 5: a worker module is a module too.
	if (
		target.endsWith(".worker.module") &&
		file !== WORKER_ROOT &&
		!isWorkerModule(file)
	) {
		return 9;
	}

	if (target.endsWith(".module") && !isCompositionRoot(file)) return 5;

	const isController =
		file.endsWith(".controller.ts") ||
		file.startsWith("src/server/api/routers/");

	if (
		isController &&
		(isSchema || target === "src/server/db" || isDrizzle(specifier))
	) {
		return 3;
	}

	// Pages, layouts and server actions are entry points too. A route may import
	// `db`: it is its own composition root.
	if (file.startsWith("src/app/")) {
		const isDb = target === "src/server/db" && basename(file) !== "route.ts";

		if (isSchema || isDb || isDrizzle(specifier)) return 3;
	}

	// adr033: a module reads config, so a tier or adapter takes plain values.
	if (target === "src/env" && readsConfigFromDeps(file)) return 8;

	// Provider SDKs bind only in worker modules (bedrock-invocation.md).
	const inAws = file.startsWith("src/server/aws/");

	if (
		(target === "src/server/aws" || target.startsWith("src/server/aws/")) &&
		!isWorkerModule(file) &&
		!inAws
	) {
		return 10;
	}

	// A raw SDK import would skip the folder above and still reach a web bundle.
	if (isAwsSdk(specifier) && !inAws) return 10;

	// Last, so an import that also breaks an older rule keeps that rule's key.
	if (crossesDomain(file, target, typeOnly)) return 11;

	return undefined;
}

function violationsIn(file: string, source: string): Violation[] {
	const found: Violation[] = [];
	const typeImports = [...source.matchAll(TYPE_IMPORT)].map(
		({ 0: text, index }) => [index, index + text.length] as const,
	);

	for (const { 0: text, 1: specifier = "", index } of source.matchAll(
		SPECIFIER,
	)) {
		const typeOnly = typeImports.some(
			([start, end]) => index >= start && index < end,
		);
		const rule = ruleBroken(file, specifier, typeOnly);

		if (rule) {
			found.push({
				rule,
				file,
				line: lineAt(source, index + text.length),
				specifier,
			});
		}
	}

	for (const { 0: text, index } of source.matchAll(RELATIONAL_QUERY)) {
		found.push({ rule: 4, file, line: lineAt(source, index), specifier: text });
	}

	return found;
}

// adr015: a lambda can freeze before telemetry ships, so every route method drains
// it. A wrapped export is the one shape checkable from text.
const ROUTE_METHOD = "GET|HEAD|POST|PUT|DELETE|PATCH|OPTIONS";
// A type annotation may hold `=>`, so only a bare `=` ends it. A star re-export
// can hide any method, so it is always flagged.
const UNWRAPPED_METHOD = new RegExp(
	`export\\s+(?:async\\s+)?function\\s+(${ROUTE_METHOD})\\b` +
		`|export\\s+(?:const|let|var)\\s+(${ROUTE_METHOD})\\b\\s*(?::(?:=>|[^=])*?)?=(?!>)(?!\\s*withFlush\\()` +
		"|export\\s+\\*",
	"g",
);
// Also catches destructured and list exports, re-exports too.
const EXPORT_LIST = /export\s+(?:const\s*)?\{([^}]*)\}/g;
const METHOD_NAME = new RegExp(`\\b(?:${ROUTE_METHOD})\\b`, "g");

function unwrappedRouteMethods(file: string, source: string): Violation[] {
	const found: Violation[] = [];

	for (const { 0: text, 1: fn, 2: name, index } of source.matchAll(
		UNWRAPPED_METHOD,
	)) {
		const method = fn ?? name ?? "*";
		const at = index + text.indexOf(method, text.indexOf(" "));
		found.push({ rule: 7, file, line: lineAt(source, at), specifier: method });
	}

	for (const { 1: list = "", index } of source.matchAll(EXPORT_LIST)) {
		const listStart = index + source.slice(index).indexOf("{") + 1;

		for (const { 0: method, index: offset } of list.matchAll(METHOD_NAME)) {
			const line = lineAt(source, listStart + offset);
			found.push({ rule: 7, file, line, specifier: method });
		}
	}

	return found;
}

function domainsWithoutModule(
	domains: readonly string[],
	modules: readonly string[],
): Violation[] {
	const owned = new Set(
		modules
			.filter((file) => !isWorkerModule(file))
			.map((file) => domainOf(file)),
	);

	return domains
		.filter((domain) => !owned.has(domain))
		.map((domain) => ({
			rule: 12,
			file: `src/server/${domain}`,
			line: 0,
			specifier: "*.module.ts",
		}));
}

const keyOf = (v: Violation) => `${v.rule} ${v.file} → ${v.specifier}`;

// Schema files import each other for foreign keys, which adr022 allows.
const scanned = globSync("src/**/*.{ts,tsx}").filter(
	(file) =>
		!/\.test\.tsx?$/.test(file) &&
		!file.endsWith(".schema.ts") &&
		!EXEMPT.includes(file),
);
// Import-rule exemptions don't apply here: every route flushes, health too.
const routes = globSync("src/app/**/route.ts");
const violations = [
	...scanned.flatMap((file) => violationsIn(file, readFileSync(file, "utf8"))),
	...routes.flatMap((file) =>
		unwrappedRouteMethods(file, readFileSync(file, "utf8")),
	),
	...domainsWithoutModule(DOMAINS, globSync("src/server/*/*.module.ts")),
];

describe("architecture (adr022, adr033)", () => {
	it("scans every source file", () => {
		expect(scanned.length).toBeGreaterThan(100);
	});

	it("finds every domain by its service", () => {
		expect(DOMAINS).toEqual([
			"allowed-senders",
			"auth",
			"balances",
			"cashflow",
			"categories",
			"cdr",
			"email",
			"expenses",
			"income",
			"outbox",
			"receipts",
			"settings",
			"transactions",
		]);
	});

	it("scans every api route for rule 7, health included", () => {
		expect(routes).toContain("src/app/api/health/route.ts");
		expect(routes.length).toBeGreaterThanOrEqual(8);
	});

	it("keeps every exempt path on disk", () => {
		const missing = [...EXEMPT, ...COMPOSITION_ROOTS].filter(
			(path) => !existsSync(path),
		);
		expect(missing).toEqual([]);
	});

	it("finds no violation missing from the to-do list", () => {
		const listed = new Set(TODO);
		const unlisted = violations
			.filter((v) => !listed.has(keyOf(v)))
			.map(
				(v) =>
					`${v.file}:${v.line} breaks rule ${v.rule} (${RULES[v.rule]}): ${v.specifier}`,
			);
		expect(unlisted).toEqual([]);
	});

	it("lists only violations that still occur", () => {
		const live = new Set(violations.map(keyOf));
		const fixed = TODO.filter((entry) => !live.has(entry));
		expect(fixed, "fixed, so delete it from the to-do list").toEqual([]);
	});

	describe("rules", () => {
		const rulesIn = (file: string, source: string) =>
			violationsIn(file, source).map((v) => v.rule);

		it("allows an own-domain schema, flags another domain's", () => {
			const file = "src/server/allowed-senders/allowed-senders.repository.ts";
			expect(
				rulesIn(file, 'import { a } from "./allowed-senders.schema";'),
			).toEqual([]);
			expect(
				rulesIn(file, 'import { r } from "~/server/receipts/receipts.schema";'),
			).toEqual([1]);
		});

		it("lets only a composition root or module import a module", () => {
			const source =
				'import { c } from "~/server/categories/categories.module";';
			expect(rulesIn("src/server/api/services.ts", source)).toEqual([]);
			expect(
				rulesIn("src/server/transactions/transactions.module.ts", source),
			).toEqual([]);
			expect(
				rulesIn("src/server/receipts/receipt-extraction.service.ts", source),
			).toEqual([5]);
		});

		it("flags drizzle-orm/* in a controller, not better-auth's drizzle adapter", () => {
			const file = "src/server/x/x.trpc.controller.ts";
			expect(
				rulesIn(file, 'import type { PgColumn } from "drizzle-orm/pg-core";'),
			).toEqual([3]);
			expect(
				rulesIn(
					file,
					'import { drizzleAdapter } from "better-auth/adapters/drizzle";',
				),
			).toEqual([]);
		});

		it("flags db.query.<table>, not tRPC's .query(", () => {
			expect(
				rulesIn(
					"src/server/x/x.repository.ts",
					"db.query.transactions.findMany()",
				),
			).toEqual([4]);
			expect(
				rulesIn(
					"src/server/x/x.trpc.controller.ts",
					"list: procedure.query(() => [])",
				),
			).toEqual([]);
		});

		it("flags db in a controller, by folder or index path", () => {
			const file = "src/server/x/x.trpc.controller.ts";
			expect(rulesIn(file, 'import { db } from "~/server/db";')).toEqual([3]);
			expect(rulesIn(file, 'import { db } from "~/server/db/index";')).toEqual([
				3,
			]);
		});

		it("flags data access in any app file, letting only a route import db", () => {
			const db = 'import { db } from "~/server/db";';
			expect(rulesIn("src/app/(dashboard)/x/page.tsx", db)).toEqual([3]);
			expect(rulesIn("src/app/(dashboard)/x/actions.ts", db)).toEqual([3]);
			expect(rulesIn("src/app/api/x/route.ts", db)).toEqual([]);
			expect(
				rulesIn("src/app/api/x/route.ts", 'import { eq } from "drizzle-orm";'),
			).toEqual([3]);
		});

		it("reads a multi-line dynamic import at the specifier's line", () => {
			const found = violationsIn(
				"src/server/x/x.trpc.controller.ts",
				'const { db } = await import(\n\t"~/server/db"\n);',
			);
			expect(found).toMatchObject([{ rule: 3, line: 2 }]);
		});

		it("lets only the blob-store adapter import @vercel/blob, not /client", () => {
			const sdk = 'import { del } from "@vercel/blob";';
			expect(rulesIn("src/server/blob-store/blob-store.ts", sdk)).toEqual([]);
			expect(rulesIn("src/server/receipts/receipts.service.ts", sdk)).toEqual([
				6,
			]);
			expect(rulesIn("src/app/api/x/route.ts", sdk)).toEqual([6]);
			expect(
				rulesIn(
					"src/app/(dashboard)/x/upload.tsx",
					'import { upload } from "@vercel/blob/client";',
				),
			).toEqual([]);
		});

		it("rule 8: flags the env in a tier, not in a module", () => {
			const source = 'import { env } from "~/env";';
			expect(rulesIn("src/server/x/x.service.ts", source)).toEqual([8]);
			expect(rulesIn("src/server/x/x.repository.ts", source)).toEqual([8]);
			expect(rulesIn("src/server/x/x.http.controller.ts", source)).toEqual([8]);
			expect(rulesIn("src/server/x/x.module.ts", source)).toEqual([]);
		});

		it("rule 8: flags the env in a domain adapter, not the better-auth config", () => {
			const source = 'import { env } from "~/env";';
			expect(rulesIn("src/server/cdr/cdr.redbark.ts", source)).toEqual([8]);
			expect(rulesIn("src/server/auth/session-reader.ts", source)).toEqual([8]);
			expect(rulesIn("src/server/cdr/cdr.worker.module.ts", source)).toEqual(
				[],
			);
			expect(rulesIn("src/server/auth/config.ts", source)).toEqual([]);
			expect(rulesIn("src/server/db/index.ts", source)).toEqual([]);
		});

		it("rule 9: lets only the worker root or a worker module import a worker module", () => {
			const source =
				'import { t } from "~/server/transactions/transactions.worker.module";';
			expect(rulesIn("src/server/api/services.ts", source)).toEqual([9]);
			expect(rulesIn("src/server/receipts/receipts.module.ts", source)).toEqual(
				[9],
			);
			expect(rulesIn("src/server/inngest/functions.ts", source)).toEqual([]);
			expect(rulesIn("src/server/cdr/cdr.worker.module.ts", source)).toEqual(
				[],
			);
		});

		it("rule 10: lets only a worker module import an AWS provider", () => {
			const bedrock = 'import { bedrock } from "~/server/aws/bedrock";';
			expect(rulesIn("src/server/inngest/functions.ts", bedrock)).toEqual([10]);
			expect(
				rulesIn("src/server/receipts/receipts.worker.module.ts", bedrock),
			).toEqual([]);
			expect(
				rulesIn(
					"src/server/aws/bedrock.ts",
					'import { c } from "./credentials";',
				),
			).toEqual([]);
		});

		it("rule 10: keeps the AWS SDK packages inside src/server/aws/", () => {
			const sdk = 'import { b } from "@ai-sdk/amazon-bedrock";';
			expect(rulesIn("src/server/aws/bedrock.ts", sdk)).toEqual([]);
			expect(rulesIn("src/server/x/x.service.ts", sdk)).toEqual([10]);
			expect(rulesIn("src/server/x/x.worker.module.ts", sdk)).toEqual([10]);
			expect(
				rulesIn(
					"src/app/api/x/route.ts",
					'import { c } from "@aws-sdk/client-s3";',
				),
			).toEqual([10]);
		});

		describe("rule 11: cross-domain imports", () => {
			const file = "src/server/email/email.service.ts";

			it("allows a type import, a module, and the documented exceptions", () => {
				expect(
					rulesIn(
						file,
						'import type { ReceiptsService } from "~/server/receipts/receipts.service";',
					),
				).toEqual([]);
				expect(
					rulesIn(
						file,
						'import type {\n\tA,\n\tB,\n} from "~/server/receipts/receipts.service";',
					),
				).toEqual([]);
				expect(
					rulesIn(
						"src/app/api/x/route.ts",
						'import { receiptsModule } from "~/server/receipts/receipts.module";',
					),
				).toEqual([]);
				expect(
					rulesIn(
						"src/server/api/root.ts",
						'import { r } from "~/server/receipts/receipts.trpc.controller";',
					),
				).toEqual([]);
				expect(
					rulesIn(
						"src/app/(dashboard)/x/page.tsx",
						'import { auth } from "~/server/auth/server";',
					),
				).toEqual([]);
				expect(
					rulesIn(file, 'import { B } from "~/server/blob-store/blob-store";'),
				).toEqual([]);
				expect(rulesIn(file, 'import { M } from "./email.mailbox";')).toEqual(
					[],
				);
			});

			it("flags a value import of another domain's tier", () => {
				expect(
					rulesIn(
						file,
						'import { ReceiptsService } from "~/server/receipts/receipts.service";',
					),
				).toEqual([11]);
				expect(
					rulesIn(
						file,
						'import { type A, type B } from "~/server/receipts/receipts.service";',
					),
				).toEqual([11]);
				expect(
					rulesIn(
						file,
						'const m = await import("~/server/receipts/receipts.service");',
					),
				).toEqual([11]);
				expect(
					rulesIn(
						file,
						'// use import type for ports\nimport { S } from "~/server/receipts/receipts.service";',
					),
				).toEqual([11]);
			});

			it("flags another domain's repository, even as a type, even from a root", () => {
				const source =
					'import type { R } from "~/server/outbox/outbox.repository";';
				expect(rulesIn(file, source)).toEqual([11]);
				expect(rulesIn("src/server/inngest/functions.ts", source)).toEqual([
					11,
				]);
			});
		});

		it("rule 12: flags a domain with no non-worker module", () => {
			expect(
				domainsWithoutModule(
					["a", "b", "c"],
					["src/server/a/a.module.ts", "src/server/b/b.worker.module.ts"],
				),
			).toEqual([
				{ rule: 12, file: "src/server/b", line: 0, specifier: "*.module.ts" },
				{ rule: 12, file: "src/server/c", line: 0, specifier: "*.module.ts" },
			]);
		});

		describe("rule 7: route methods", () => {
			const file = "src/app/api/x/route.ts";
			const methodsIn = (source: string) =>
				unwrappedRouteMethods(file, source).map((v) => v.specifier);

			it("allows a method wrapped in withFlush", () => {
				expect(
					methodsIn("export const GET = withFlush(handlers.GET);"),
				).toEqual([]);
				expect(
					methodsIn("export const POST = withFlush(\n\tasync () => x,\n);"),
				).toEqual([]);
			});

			it("flags a function declaration", () => {
				expect(methodsIn("export async function GET() {}")).toEqual(["GET"]);
				expect(methodsIn("export function DELETE() {}")).toEqual(["DELETE"]);
			});

			it("flags a destructured export", () => {
				expect(
					methodsIn("export const { GET, POST } = toNextJsHandler(x);"),
				).toEqual(["GET", "POST"]);
			});

			it("flags an export list, aliased or re-exported", () => {
				expect(methodsIn("export { handler as GET };")).toEqual(["GET"]);
				expect(methodsIn('export { PUT } from "./other";')).toEqual(["PUT"]);
			});

			it("flags a const not bound to withFlush", () => {
				expect(methodsIn("export const POST = handler;")).toEqual(["POST"]);
				expect(methodsIn("export const GET = other(withFlush(h));")).toEqual([
					"GET",
				]);
			});

			it("reads past a type annotation", () => {
				expect(methodsIn("export const GET: Handler = handler;")).toEqual([
					"GET",
				]);
				expect(
					methodsIn(
						"export const GET: (r: Request) => Promise<Response> = withFlush(h);",
					),
				).toEqual([]);
			});

			it("flags let and var", () => {
				expect(methodsIn("export let POST = handler;")).toEqual(["POST"]);
				expect(methodsIn("export var GET = handler;")).toEqual(["GET"]);
			});

			it("flags a star re-export", () => {
				expect(methodsIn('export * from "./other";')).toEqual(["*"]);
			});

			it("ignores route config exports", () => {
				expect(methodsIn("export const maxDuration = 300;")).toEqual([]);
				expect(methodsIn('export const dynamic = "force-dynamic";')).toEqual(
					[],
				);
			});

			it("reports the method's line", () => {
				expect(
					unwrappedRouteMethods(file, "\nexport {\n\th as GET,\n};"),
				).toMatchObject([{ rule: 7, line: 3, specifier: "GET" }]);
			});
		});
	});
});
