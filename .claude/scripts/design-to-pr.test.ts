// Run: node --test .claude/scripts/design-to-pr.test.ts
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const WORKFLOW = join(import.meta.dirname, "../workflows/design-to-pr.js");
const HOOK = join(import.meta.dirname, "start-design-to-pr.sh");
const DOC = "thoughts/designs/2026-01-01-x.md";

type Result = Record<string, unknown> | string | null;
type Call = { label: string; prompt: string; model: string; schema?: object };

const done = { status: "done", notes: "", forUser: [] as string[] };
const phaseOf = (number: number, extra = {}) => ({
	number,
	title: `P${number}`,
	built: false,
	ui: false,
	sensitive: false,
	...extra,
});
const planOf = (...phases: ReturnType<typeof phaseOf>[]) => ({
	...done,
	plan: "thoughts/plans/p.md",
	branch: "feat/x",
	phases,
});
const validated = {
	...done,
	fixed: [] as string[],
	skipped: [] as string[],
	failing: [] as string[],
	revalidate: false,
};
const changedBehaviour = {
	...validated,
	fixed: ["guard null"],
	revalidate: true,
};
const pullRequest = { ...done, url: "https://pr/1", title: "feat: x" };
const reviewed = "No findings.";

/** Runs design-to-pr.js with canned agent results, keyed by agent label. */
async function run(args: unknown, results: Record<string, Result> = {}) {
	const calls: Call[] = [];

	const defaults = (label: string): Result => {
		if (label === "plan") return planOf(phaseOf(1), phaseOf(2));
		if (label.startsWith("validate")) return validated;
		if (label.startsWith("pull-request")) return pullRequest;
		if (/^(code-|quality-|security-|design-)/.test(label)) return reviewed;

		return done;
	};

	const agent = async (prompt: string, options: Omit<Call, "prompt">) => {
		calls.push({ ...options, prompt });

		return options.label in results
			? results[options.label]
			: defaults(options.label);
	};

	const parallel = (thunks: (() => Promise<Result>)[]) =>
		Promise.all(thunks.map((thunk) => thunk()));
	const AsyncFunction = (async () => {}).constructor as FunctionConstructor;
	const body = readFileSync(WORKFLOW, "utf8").replace("export const", "const");
	const script = new AsyncFunction(
		"args",
		"agent",
		"parallel",
		"phase",
		"log",
		body,
	);
	const result = await script(
		args,
		agent,
		parallel,
		() => {},
		() => {},
	);

	return { result, calls, labels: calls.map((call) => call.label) };
}

test("one run builds one phase, each stage in its own agent", async () => {
	const { result, labels } = await run({ doc: DOC });

	assert.deepEqual(labels, [
		"plan",
		"implement-1",
		"commit-1",
		"code-review-1",
		"quality-control-1",
		"code-comment-1",
		"validate-1",
		"commit-fixes-1",
		"pull-request",
	]);
	assert.equal(result.status, "done");
	assert.equal(result.phase, "phase 1 of 2: P1");
	assert.equal(result.pullRequest.url, "https://pr/1");
});

test("validate runs the audit that CI runs", async () => {
	const { calls } = await run({ doc: DOC });
	const validate = calls.find((call) => call.label === "validate-1");

	assert.match(validate?.prompt ?? "", /make audit/);
});

test("a finished run hands the PR to a watcher", async () => {
	const { result } = await run({ doc: DOC });

	assert.match(result.next, /subscribe_pr_activity/);
	assert.match(result.next, /\/autofix-pr/);
});

test("takes a bare path, as typed after /design-to-pr", async () => {
	const { calls } = await run(`${DOC}\n`);

	assert.match(calls[0].prompt, new RegExp(`Input doc: ${DOC}`));
});

test("asks for a doc when none is given", async () => {
	const { result, calls } = await run(undefined);

	assert.equal(result.status, "needs_input");
	assert.equal(calls.length, 0);
});

test("text after the path is a change to make to the plan first", async () => {
	const { calls } = await run(`${DOC} drop phase 3,\nuse a queue`);

	assert.match(calls[0].prompt, new RegExp(`Input doc: ${DOC}\n`));
	assert.match(
		calls[0].prompt,
		/wants this changed first: drop phase 3,\nuse a queue/,
	);
});

test("a later run builds the next phase, and says so in the PR", async () => {
	const plan = planOf(phaseOf(2), phaseOf(3));
	const { result, calls, labels } = await run({ doc: DOC }, { plan });
	const pr = calls.find((call) => call.label === "pull-request");

	assert.ok(labels.includes("implement-2"));
	assert.ok(!labels.includes("implement-3"));
	assert.equal(result.phase, "phase 2 of 3: P2");
	assert.match(pr?.prompt ?? "", /This PR is phase 2 of 3 \(P2\)/);
});

test("a phase that is already built goes straight to review", async () => {
	const plan = planOf(phaseOf(1, { built: true }), phaseOf(2));
	const { labels } = await run({ doc: DOC }, { plan });

	assert.deepEqual(labels.slice(0, 2), ["plan", "code-review-1"]);
});

test("the next phase waits for this PR to merge", async () => {
	const { result } = await run({ doc: DOC });

	assert.match(result.next, /Phase 2 \(P2\) is next[\s\S]*has merged/);
	assert.match(
		result.next,
		/name: "design-to-pr", args: \{ doc: "thoughts\/plans\/p\.md" \}/,
	);
});

test("the last phase starts nothing after it", async () => {
	const plan = planOf(phaseOf(3));
	const { result } = await run({ doc: DOC }, { plan });

	assert.match(result.next, /last phase/);
	assert.doesNotMatch(result.next, /Workflow\(/);
});

test("a plan with every phase shipped builds nothing", async () => {
	const { result, labels } = await run({ doc: DOC }, { plan: planOf() });

	assert.deepEqual(labels, ["plan"]);
	assert.equal(result.status, "done");
	assert.match(result.next, /every phase of this plan has shipped/);
});

test("a question ends the run, and the answer carries on from it", async () => {
	const asked = {
		"implement-1": {
			...done,
			status: "needs_input",
			question: "A or B?",
			notes: "half built",
		},
	};
	const paused = await run({ doc: DOC }, asked);

	assert.equal(paused.result.status, "needs_input");
	assert.equal(paused.result.question, "A or B?");
	assert.equal(paused.labels.at(-1), "implement-1");
	assert.match(paused.result.next, /"implement-1":"<their reply, word/);

	const resumed = await run(
		{ doc: DOC, answers: { "implement-1": "B please" } },
		asked,
	);
	const followUp = resumed.calls[2];

	// Resume replays the longest unchanged prefix, so earlier prompts must match exactly.
	assert.deepEqual(resumed.calls.slice(0, 2), paused.calls);
	assert.equal(followUp.label, "implement-1.2");
	assert.match(followUp.prompt, /A or B\?[\s\S]*B please[\s\S]*half built/);
	assert.equal(resumed.result.status, "done");
});

test("a second question on one stage keeps the first answer", async () => {
	const ask = (question: string) => ({
		...done,
		status: "needs_input",
		question,
	});
	const { result } = await run(
		{ doc: DOC, answers: { plan: "one" } },
		{ plan: ask("first?"), "plan.2": ask("second?") },
	);

	assert.equal(result.question, "second?");
	assert.match(result.next, /"plan":"one","plan.2":"<their reply, word/);
});

test("failing checks ask before a PR opens", async () => {
	const { result, labels } = await run(
		{ doc: DOC },
		{ "validate-1": { ...validated, failing: ["make test: 1 failed"] } },
	);

	assert.equal(result.status, "needs_input");
	assert.match(result.question, /make test: 1 failed/);
	assert.ok(!labels.includes("pull-request"));
});

test("validate runs again until no fix changes behaviour", async () => {
	const { result, calls, labels } = await run(
		{ doc: DOC },
		{
			"validate-1": {
				...changedBehaviour,
				skipped: ["nit: x"],
				forUser: ["audit: vite"],
			},
			"code-review-1": "COULD NOT RUN: busy",
			"validate-2": changedBehaviour,
			"validate-3": changedBehaviour,
		},
	);
	const second = calls.find((call) => call.label === "validate-2");

	assert.deepEqual(
		labels.filter((label) => /^(code-review|validate|commit-fix)/.test(label)),
		[1, 2, 3, 4].flatMap((round) => [
			`code-review-${round}`,
			`validate-${round}`,
			`commit-fixes-${round}`,
		]),
	);
	assert.match(second?.prompt ?? "", /Don't raise these again:\n- nit: x/);
	assert.match(second?.prompt ?? "", /Don't repeat these:\n- audit: vite/);
	assert.equal(result.rounds, 4);
	// Round 2 ran the reviewer that round 1 couldn't, so that gap is closed.
	assert.deepEqual(result.forUser, ["audit: vite"]);
});

test("rounds that never settle ask, then go on or open the PR", async () => {
	const unsettled = Object.fromEntries(
		[1, 2, 3, 4, 5].map((round) => [`validate-${round}`, changedBehaviour]),
	);
	const answered = (reply: string) =>
		run({ doc: DOC, answers: { "validate-5-again": reply } }, unsettled);
	const paused = await run({ doc: DOC }, unsettled);

	assert.equal(paused.result.status, "needs_input");
	assert.match(paused.result.question, /5 times[\s\S]*- guard null/);
	assert.match(paused.result.next, /"validate-5-again":"<yes to keep going/);
	assert.equal(paused.labels.at(-1), "commit-fixes-5");

	const more = await answered("yes");

	assert.equal(more.result.rounds, 6);
	assert.deepEqual(more.result.forUser, []);

	const enough = await answered("no");

	assert.equal(enough.result.rounds, 5);
	assert.match(enough.result.forUser[0], /nothing has validated it/);
	assert.ok(enough.labels.includes("pull-request"));
});

test("adds security and design lenses only when this phase needs them", async () => {
	const plan = planOf(phaseOf(1, { ui: true, sensitive: true }));
	const later = planOf(phaseOf(1), phaseOf(2, { ui: true, sensitive: true }));
	const plain = await run({ doc: DOC }, { plan: later });
	const { result, calls, labels } = await run(
		{ doc: DOC },
		{ plan, "design-review-1": "COULD NOT RUN: no DB" },
	);

	const design = calls.find((call) => call.label === "design-review-1");

	assert.ok(!plain.labels.some((label) => /^(security|design)-/.test(label)));
	assert.ok(labels.includes("security-review-1"));
	assert.match(
		design?.prompt ?? "",
		/\/design-review thoughts\/plans\/p\.md 1/,
	);
	assert.deepEqual(result.forUser, ["/design-review: COULD NOT RUN: no DB"]);
});

test("reviewers reply in text, and their reports reach validate", async () => {
	const { calls } = await run(
		{ doc: DOC },
		{ "code-review-1": "src/a.ts:3 drops the last row" },
	);
	const find = (label: string) => calls.find((call) => call.label === label);

	// A schema would send a forked review's findings to a tool call nobody reads.
	assert.equal(find("code-review-1")?.schema, undefined);
	assert.match(
		find("validate-1")?.prompt ?? "",
		/src\/a\.ts:3 drops the last row/,
	);
});

test("a dead agent stops the run with a way to retry", async () => {
	const { result, labels } = await run({ doc: DOC }, { "commit-1": null });

	assert.equal(result.status, "stopped");
	assert.equal(result.stage, "commit-1");
	assert.equal(labels.at(-1), "commit-1");
});

const command = (name: string) => ({
	type: "user",
	message: {
		role: "user",
		content: `<command-message>${name}</command-message>\n<command-name>/${name}</command-name>`,
	},
});
const toolUse = (name: string, input: Record<string, unknown>) => ({
	type: "assistant",
	message: { role: "assistant", content: [{ type: "tool_use", name, input }] },
});

/** Runs the Stop hook in a scratch repo holding one design doc. */
function stop(
	lines: (cwd: string) => unknown[],
	{ design = "# Design\n", plan = "", active = false } = {},
) {
	const cwd = mkdtempSync(join(tmpdir(), "design-to-pr-hook-"));
	const transcript = join(cwd, "transcript.jsonl");

	mkdirSync(join(cwd, "thoughts/designs"), { recursive: true });
	mkdirSync(join(cwd, "thoughts/plans"));
	writeFileSync(join(cwd, DOC), design);
	writeFileSync(join(cwd, "thoughts/plans/p.md"), plan);
	writeFileSync(
		transcript,
		lines(cwd)
			.map((line) => JSON.stringify(line))
			.join("\n"),
	);

	const fire = () =>
		spawnSync(HOOK, {
			encoding: "utf8",
			env: { ...process.env, TMPDIR: cwd },
			input: JSON.stringify({
				session_id: "s1",
				transcript_path: transcript,
				cwd,
				stop_hook_active: active,
			}),
		}).stdout;

	return { first: fire(), second: fire() };
}

const wroteDoc = (cwd: string) =>
	toolUse("Write", { file_path: join(cwd, DOC), content: "# Design" });
// Real transcripts mix in lines that carry no message.
const bookkeeping = { type: "system", subtype: "task_summary" };
const brainstormed = (cwd: string) => [
	bookkeeping,
	command("brainstorm"),
	bookkeeping,
	wroteDoc(cwd),
	bookkeeping,
];

test("hook starts design-to-pr after a brainstorm, once", () => {
	const { first, second } = stop(brainstormed);
	const context = JSON.parse(first).hookSpecificOutput.additionalContext;

	assert.ok(
		context.includes(
			`Workflow({ name: "design-to-pr", args: { doc: "${DOC}" } })`,
		),
	);
	assert.equal(second, "");
});

test("hook starts design-to-pr after /domain-model clears the appendices", () => {
	const { first } = stop((cwd) => [
		command("domain-model"),
		toolUse("Edit", { file_path: join(cwd, DOC) }),
	]);

	assert.notEqual(first, "");
});

const silent: [string, Parameters<typeof stop>][] = [
	["no brainstorm ran", [(cwd) => [wroteDoc(cwd)]]],
	[
		"the doc was only read",
		[
			(cwd) => [
				command("brainstorm"),
				toolUse("Read", { file_path: join(cwd, DOC) }),
			],
		],
	],
	[
		"/domain-model is still due",
		[brainstormed, { design: "# Design\n\n## ADR Candidates\n" }],
	],
	["a plan names the doc", [brainstormed, { plan: `design: ${DOC}\n` }]],
	[
		"design-to-pr was launched by hand",
		[
			(cwd) => [
				...brainstormed(cwd),
				toolUse("Workflow", { name: "design-to-pr", args: { doc: DOC } }),
			],
		],
	],
	["a stop hook is already running", [brainstormed, { active: true }]],
];

for (const [when, args] of silent) {
	test(`hook stays silent when ${when}`, () => {
		assert.equal(stop(...args).first, "");
	});
}
