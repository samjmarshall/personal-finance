#!/bin/bash
# start-design-to-pr.sh — start /design-to-pr once a /brainstorm design doc is ready to build.
# Invoked by the Stop hook in .claude/settings.json; receives hook JSON on stdin.
# Fires once per session and doc. Prints nothing when there is nothing to start.
set -uo pipefail

# Hooks inherit the parent env, but normalize PATH so jq always resolves.
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"

INPUT=$(cat)
field() { printf '%s' "$INPUT" | jq -r "$1 // empty" 2>/dev/null; }

[ "$(field .stop_hook_active)" = "true" ] && exit 0

TRANSCRIPT=$(field .transcript_path)
CWD=$(field .cwd)
SESSION=$(field .session_id)
[ -f "$TRANSCRIPT" ] || exit 0

# Most turns never touch a design doc, so skip the parse for them.
grep -q 'thoughts/designs/' "$TRANSCRIPT" || exit 0

# The last design doc this session wrote or edited, but only if /brainstorm or
# /domain-model ran here. Empty when design-to-pr was already launched by hand.
DOC=$(jq -rn '
  reduce (inputs | select(.message.content?)) as $line ({};
    $line.message.content as $content
    | ($content | if type == "string" then . else (map(.text? // empty) | join("\n")) end) as $text
    | if $line.type == "user" and ($text | test("<command-name>/(brainstorm|domain-model)</command-name>"))
      then .designed = true else . end
    | reduce ($content | arrays | .[] | select(.type? == "tool_use")) as $call (.;
        if $call.name == "Skill" and $call.input.skill == "brainstorm" then .designed = true
        elif $call.name == "Workflow" and ($call.input | tostring | test("design-to-pr")) then .launched = true
        elif ($call.name | IN("Write", "Edit", "MultiEdit"))
          and (($call.input.file_path // "") | test("(^|/)thoughts/designs/[^/]+\\.md$"))
        then .doc = $call.input.file_path else . end))
  | if .designed and (.launched | not) then .doc // empty else empty end
' "$TRANSCRIPT" 2>/dev/null)

[ -n "$DOC" ] && [ -f "$DOC" ] || exit 0

# /domain-model is user-only and /write-plan refuses to start until it clears these.
grep -qE '^## (ADR Candidates|Terminology TODO)' "$DOC" && exit 0

# A plan that names the doc means this design is already past brainstorming.
grep -qsF "$(basename "$DOC")" "$(dirname "$DOC")"/../plans/*.md && exit 0

MARKER="${TMPDIR:-/tmp}/design-to-pr-kickoff-$SESSION-$(basename "$DOC" .md)"
[ -e "$MARKER" ] && exit 0
touch "$MARKER" || exit 0

jq -n --arg doc "${DOC#"$CWD"/}" '{
  hookSpecificOutput: {
    hookEventName: "Stop",
    additionalContext: (
      "The design doc \($doc) is ready. In this repo a finished brainstorm goes straight on to the rest of the workflow (docs/README.md, Dev workflow). Launch it now: Workflow({ name: \"design-to-pr\", args: { doc: \"\($doc)\" } }). Then tell them in one line that it is running and that you will only come back with a question or the PR for the first phase.\n\n" +
      "Do not launch it if they said they want tickets, more changes, or to wait. If they still owe you an answer about this design, end your turn and launch it once that is settled. If the launch is denied, do not run the steps another way: say it was denied and that typing `/design-to-pr \($doc)` starts it.\n\n" +
      "When the run ends, follow the \"next\" field in its result."
    )
  }
}'
