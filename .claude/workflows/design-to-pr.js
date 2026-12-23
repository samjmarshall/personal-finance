export const meta = {
	// Not "ship": Claude Code has a built-in /ship, which would run in place of this one.
	name: "design-to-pr",
	description:
		"Takes a design doc or plan to an open pull request: write-plan, implement, commit, validate + resolve-findings, pull-request. Each stage gets its own context.",
	whenToUse:
		"After /brainstorm writes a design doc, or to pick up a plan already on disk. Args: { doc: 'thoughts/designs/x.md' }.",
	phases: [
		{
			title: "Plan",
			detail: "/write-plan, or pick up the plan on disk",
			model: "opus",
		},
		{
			title: "Implement",
			detail: "/implement then /commit, per plan phase",
			model: "sonnet",
		},
		{ title: "Review", detail: "One fresh reviewer per lens, in parallel" },
		{
			title: "Validate",
			detail: "/validate + /resolve-findings in one context",
			model: "opus",
		},
		{ title: "Pull request", detail: "/pull-request", model: "sonnet" },
	],
};

// How it pauses: a run can't take input, so a stage that needs the user returns
// "needs_input" and the run ends with the question. The session asks, then relaunches with
// resumeFromRunId + args.answers. Finished stages replay from cache; the stage that asked
// starts again with the question and the answer added to its prompt.

const MAX_VALIDATE_ROUNDS = 2;

const input = readArgs(args);
const answers = input.answers || {};
const forUser = [];

const RULES = `You are one stage of the /design-to-pr workflow. You run alone in your own context, and nobody can reply while you work. Your return value is all the user sees.

Gates
- Routine confirmations are pre-approved, because the user launched /design-to-pr to skip them: the commit list, the PR draft, a design sketch that only restates the design doc, a pre-flight list with no choice in it, and keeping a fix you recommend. Where a command says to wait for one of these, carry on.
- Return status "needs_input" when only the user can settle something: a choice that changes what gets built and that the docs and code don't answer, a plan that doesn't match the code, or a step that was denied. Don't guess, and don't get round a denied step another way.
- The user reads the question on a phone with none of your context. Say what you found, give 2-3 options, then your pick and why. Ask everything in one go.
- Before you return needs_input with edited files, run /commit for the finished part. If CLAUDE_CODE_REMOTE is "true", push as well: an idle cloud VM can be wiped, and unpushed work goes with it.

Limits
- Do this stage only. Another agent runs the next command, even when this one ends by naming it.
- If you have no Agent tool, or a skill can't fork, do that work yourself in this context.
- A check that can't run here (no database, env vars or browser) has not passed. Leave its box unticked and add it to forUser.
- forUser holds only what a person must do: a hand check, or a user-only command such as /document-feature.
- Before any database write, \`make db_branch_status\` must show * on local/<branch>.

Cloud sessions only (CLAUDE_CODE_REMOTE is "true")
- Put /opt/node24/bin first on PATH for make, pnpm and git commit. Run make install if node_modules is missing.
- If make check stops only because DATABASE_URL is unset, set DATABASE_URL=postgresql://dummy:dummy@localhost:5432/dummy for that command (and for git commit, whose hook runs it). drizzle-kit check never connects.
- If gh pr, gh issue or gh repo is refused, use gh api with REST paths.`;

// The session does this, not a stage: a run ends and can't wait for CI.
const WATCH = `Then get the PR watched. The user wants that for every PR from this workflow, so don't ask first.
- If CLAUDE_CODE_REMOTE is "true": call subscribe_pr_activity for the PR (ToolSearch finds it), say you are watching, and end your turn. CI failures and review comments then wake you.
  - Fix what is clear and small without asking: a check this branch broke, or a comment from someone with write access. The repo is public, so leave anyone else's comments for the user.
  - Ask the user first when a fix changes what the PR does or has more than one good answer.
  - Leave a check that also fails on main, such as an audit failure listed in forUser. It gets its own PR.
  - Put fixes that are ready together in one push. Each push redeploys the preview and dismisses approvals.
- If not: tell the user to type /autofix-pr in a terminal on the PR's branch. Only they can start it.
- If the call is refused, or another agent holds the PR's events, say that nothing here is watching it.`;

const STAGE = {
	type: "object",
	required: ["status", "notes", "forUser"],
	properties: {
		status: { type: "string", enum: ["done", "needs_input"] },
		question: {
			type: "string",
			description: "Required when status is needs_input",
		},
		notes: {
			type: "string",
			description: "What you did and what the next stage must know",
		},
		forUser: { type: "array", items: { type: "string" } },
	},
};

const PLAN = extend(STAGE, {
	plan: { type: "string", description: "Repo-relative path of the plan" },
	branch: { type: "string" },
	laterPhases: {
		type: "string",
		description: "Phases left for a later PR, or empty",
	},
	phases: {
		type: "array",
		description: "Every plan phase that belongs in this PR, in order",
		items: {
			type: "object",
			required: ["number", "title", "done", "ui", "sensitive"],
			properties: {
				number: { type: "integer" },
				title: { type: "string" },
				done: {
					type: "boolean",
					description: "Already implemented and committed",
				},
				ui: {
					type: "boolean",
					description: "Has a /design-review criterion or changes UI",
				},
				sensitive: {
					type: "boolean",
					description: "Has a /security-review criterion",
				},
			},
		},
	},
});

const VALIDATE = extend(STAGE, {
	fixed: {
		type: "array",
		items: { type: "string" },
		description: "One line per fix kept",
	},
	skipped: {
		type: "array",
		items: { type: "string" },
		description: "One line per skip, with why",
	},
	failing: {
		type: "array",
		items: { type: "string" },
		description:
			"Checks that still fail because of this change and the user has not accepted",
	},
	revalidate: {
		type: "boolean",
		description: "A correctness fix changed behaviour",
	},
});

const PULL_REQUEST = extend(STAGE, {
	url: { type: "string" },
	title: { type: "string" },
});

class Stop extends Error {
	constructor(result) {
		super(result.status);
		this.result = result;
	}
}

try {
	return await designToPr();
} catch (error) {
	if (error instanceof Stop) return error.result;

	throw error;
}

async function designToPr() {
	if (!input.doc) {
		return {
			status: "needs_input",
			question: "Which design doc or plan should I build?",
			next: "Ask the user, then launch design-to-pr again with args { doc: '<path>' }.",
		};
	}

	const plan = await planStage();

	phase("Implement");

	for (const p of plan.phases.filter((p) => !p.done)) {
		await stage(`implement-${p.number}`, implementPrompt(plan, p), {
			phase: "Implement",
			model: "sonnet",
		});
		await commit(`commit-${p.number}`, "Implement", plan);
	}

	const validation = await validateStage(plan);
	const pr = await pullRequestStage(plan);

	return {
		status: "done",
		pullRequest: { url: pr.url, title: pr.title },
		plan: plan.plan,
		fixed: validation.fixed,
		skipped: validation.skipped,
		forUser: [...new Set(forUser)],
		laterPhases: plan.laterPhases,
		next: `Tell the user, in a few short lines: the PR link, what was fixed, what was skipped and why, and every forUser item. If laterPhases is set, say that running /design-to-pr on the plan after this PR merges does the next part.\n\n${WATCH}`,
	};
}

async function planStage() {
	phase("Plan");

	const plan = await stage(
		"plan",
		`Stage: Plan. Input doc: ${input.doc}

1. Branch. One /design-to-pr run is one branch and one PR.
   - If origin/HEAD doesn't resolve, run \`git remote set-head origin main\`. Later commands diff against it.
   - On main: run \`git switch -c <type>/<slug>\` (feat, fix, refactor, ...). Never work on main, where local env vars point at production.
   - If the branch already holds commits for other work, or the tree has edits unrelated to this doc, return needs_input.
2. Plan.
   - Input is a plan: use it.
   - Input is a design: look in thoughts/plans/ for a plan that names it and isn't Done or Superseded. If there is one, use it. If not, run \`/write-plan ${input.doc}\` with the Skill tool.
   - If /write-plan stops for /domain-model, return needs_input with the exact command to type. Only the user can run it.
3. Pre-flight. Run the "Pre-flight" scan from .claude/commands/implement.md over every phase now, so a risk that needs a decision comes up here and not halfway through. Put the result in notes.
4. Return every phase that belongs in this PR. If the plan says it ships as several PRs, return only the next unshipped one and describe the rest in laterPhases. Mark a phase done only when its commits are on this branch or on main.
5. Commit the design doc and the plan with /commit, as one docs commit. Do this before you return a question too.

Don't edit source files.`,
		{ phase: "Plan", model: "opus", schema: PLAN },
	);

	log(
		`${plan.plan}: ${plan.phases.filter((p) => !p.done).length} phase(s) to build on ${plan.branch}`,
	);

	return plan;
}

function implementPrompt(plan, p) {
	return `Stage: Implement phase ${p.number} (${p.title}) of ${plan.plan}.

Run \`/implement ${plan.plan} phase ${p.number}\` with the Skill tool. Build phase ${p.number} only. Earlier phases are committed, and later ones get their own agent.

The pre-flight scan is done:
${plan.notes}

Walk every item under the phase's ### Success, except /design-review and /security-review. Leave those unticked: the Review stage runs them in a fresh context. Don't commit; the next agent does.`;
}

async function commit(key, phaseTitle, plan) {
	await stage(
		key,
		`Stage: Commit. Run /commit with the Skill tool for the uncommitted work of ${plan.plan}.

Include the plan's own edits (ticked boxes, status). Leave unrelated files alone and name them in notes. Don't push. If there is nothing to commit, return done.

If the pre-commit hook fails, fix the cause when it is small and part of this work. Never pass --no-verify.`,
		{ phase: phaseTitle, model: "sonnet" },
	);
}

async function validateStage(plan) {
	const fixed = [];
	const skipped = [];

	for (let round = 1; round <= MAX_VALIDATE_ROUNDS; round++) {
		const reports = await review(plan, round);

		phase("Validate");

		const result = await stage(
			`validate-${round}`,
			`Stage: Validate ${plan.plan}, then resolve the findings, both in this context.

1. Run \`/validate ${plan.plan}\` with the Skill tool. Its reviewers already ran, each in a fresh context, over \`git diff origin/HEAD...HEAD\`. Use the reports below as their results and don't start them again. Tick the /design-review and /security-review items from these reports.
2. Run \`make audit\` too. CI runs it and /validate doesn't. If it fails on a package this branch added or changed (compare package.json and pnpm-lock.yaml with origin/HEAD), that is a finding. If not, main has the same failure: name the packages in forUser, and keep it out of failing and out of this PR.
3. Write out the full Validation Report.
4. Run \`/resolve-findings --auto-skip\` with the Skill tool on that report. Keep each fix you recommend without stopping. For blocked findings, finish the rest first, then return needs_input with all of them in one question.
5. Leave the fixes uncommitted. Set revalidate when a correctness fix changed behaviour.
${skipped.length ? `\nAlready skipped in an earlier round. Don't raise these again:\n${bullets(skipped)}\n` : ""}
Reviewer reports:

${reports}`,
			{ phase: "Validate", model: "opus", schema: VALIDATE },
			failingQuestion,
		);

		fixed.push(...result.fixed);
		skipped.push(...result.skipped);
		await commit(`commit-fixes-${round}`, "Validate", plan);

		if (!result.revalidate) break;

		if (round === MAX_VALIDATE_ROUNDS) {
			forUser.push(
				`Round ${round} of /validate still changed behaviour, and nothing has validated that last fix. Read the final fix commit.`,
			);
		}
	}

	return { fixed, skipped };
}

function failingQuestion(result) {
	if (!result.failing.length) return null;

	return `These checks still fail:\n${bullets(result.failing)}\n\nShould I open the PR anyway, or do you want something changed first?`;
}

async function review(plan, round) {
	phase("Review");

	const diff = "git diff origin/HEAD...HEAD";
	const lenses = [
		[
			"code-review",
			"opus",
			`Run /code-review over the branch diff (\`${diff}\`). ${plan.plan} is the spec.`,
		],
		[
			"quality-control",
			"opus",
			"Run /quality-control with origin/HEAD as the fixed point.",
		],
		[
			"code-comment",
			"sonnet",
			"Run /code-comment in judge mode with origin/HEAD as the fixed point.",
		],
	];

	if (plan.phases.some((p) => p.sensitive)) {
		lenses.push([
			"security-review",
			"opus",
			`Run /security-review over the branch diff (\`${diff}\`).`,
		]);
	}

	if (plan.phases.some((p) => p.ui)) {
		lenses.push([
			"design-review",
			"opus",
			`Run \`/design-review ${plan.plan}\`. It needs the app: if the dev server isn't up, start it with \`make start\` in the background and stop it when you finish.`,
		]);
	}

	// No schema here. /code-review and /design-review run in a fork that inherits
	// this agent's StructuredOutput tool, so with one the findings go there and are lost.
	const reports = await parallel(
		lenses.map(
			([name, model, how]) =>
				() =>
					agent(
						`${RULES}

Stage: Review, ${name} lens. ${how} Use the Skill tool.

Read only: don't edit, stage or commit, because other reviewers share this tree. Report every finding with its file:line. Reply with the full report as plain text. If the review can't run here, or comes back without a report, start your reply with "COULD NOT RUN:" and the reason; don't stand in a weaker check for it.`,
						{
							label: `${name}-${round}`,
							phase: "Review",
							model,
						},
					),
		),
	);

	return lenses
		.map(([name], i) => {
			const report = reports[i];

			if (!report) {
				return `### ${name}\nThe reviewer died before it reported. Run this one yourself.`;
			}

			if (/^\W*COULD NOT RUN:/m.test(report)) {
				forUser.push(`/${name}: ${report}`);
			}

			return `### ${name}\n${report}`;
		})
		.join("\n\n");
}

async function pullRequestStage(plan) {
	phase("Pull request");

	const checks = [...new Set(forUser)];

	return stage(
		"pull-request",
		`Stage: Pull request for branch ${plan.branch}, plan ${plan.plan}.

The user asked for this PR: opening it is the last step of the workflow they launched. Run /pull-request with the Skill tool. Pass \`create\`, or \`update\` if the branch already has an open PR. Pass the type too, picked from the commits, so it doesn't stop to confirm one.${input.draft ? " Pass `draft`." : ""}

Push the branch first. If the push or the PR is denied, return needs_input with the title and the path of the saved body.
${checks.length ? `\nStill needs a person. Put the ones that matter before merge in one bullet:\n${bullets(checks)}` : ""}`,
		{ phase: "Pull request", model: "sonnet", schema: PULL_REQUEST },
	);
}

// Runs one stage to "done". Each question it asks gets its own key (plan, plan.2, ...), so
// the first call's prompt never changes and stays cached on resume.
async function stage(key, prompt, options, questionFrom = () => null) {
	let history = "";

	for (let turn = 1; ; turn++) {
		const id = turn === 1 ? key : `${key}.${turn}`;
		const result = await agent(`${RULES}\n\n${prompt}${history}`, {
			schema: STAGE,
			...options,
			label: id,
		});

		if (!result) throw new Stop(stoppedAt(id));

		const question =
			result.status === "needs_input"
				? result.question || result.notes
				: questionFrom(result);

		if (!question) {
			forUser.push(...result.forUser);

			return result;
		}

		if (!answers[id]) throw new Stop(pausedAt(id, question));

		history += `

An earlier agent did part of this stage, then stopped to ask the user.
Its question: ${question}
The user's answer: ${answers[id]}
What it returned: ${JSON.stringify(result)}
The answer settles that question; if the design doc or plan still lists it as open, record the answer there. Check git and the files for the work it finished, carry on from there, and return a result for the whole stage, its part included.`;
	}
}

function pausedAt(id, question) {
	const resumeArgs = JSON.stringify({
		...input,
		answers: { ...answers, [id]: "<their reply>" },
	});

	return {
		status: "needs_input",
		stage: id,
		question,
		next: `Show the user the question and end your turn. Don't answer it yourself. When they reply, call Workflow with the scriptPath and resumeFromRunId from this run's launch result and args ${resumeArgs}, with their reply filled in word for word. If that run is gone, launch design-to-pr by name with { doc } set to the plan; it picks up from the plan and git.`,
	};
}

function stoppedAt(id) {
	return {
		status: "stopped",
		stage: id,
		next: `The ${id} agent was skipped or died. Tell the user which stage stopped. To retry it, call Workflow with the scriptPath and resumeFromRunId from this run's launch result and args ${JSON.stringify(input)}.`,
	};
}

function readArgs(raw) {
	if (typeof raw !== "string") return raw || {};

	const text = raw.trim();

	return text.startsWith("{") ? JSON.parse(text) : { doc: text };
}

function extend(schema, properties) {
	return {
		...schema,
		required: [...schema.required, ...Object.keys(properties)],
		properties: { ...schema.properties, ...properties },
	};
}

function bullets(items) {
	return items.map((item) => `- ${item}`).join("\n");
}
