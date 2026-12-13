#!/bin/sh
# Refuses text shaped like a token: in the staged changes (`staged`, run by the pre-commit hook) or
# in every tracked file (`tree`, run by CI). The shapes are secret-patterns.ere beside this file,
# one extended regex a line, no comments or blank lines (a blank line would match everything):
# npm, GitHub, Anthropic, OpenRouter, OpenAI and Google keys (security audit 2026-12-12, L5).
# It names files, never what matched. Exit 0 clean, 1 found, 2 it couldn't check.
# The core's tools/ and the plugin template's carry the same file (the template test).
PATTERNS="$(dirname "$0")/secret-patterns.ere"
if [ ! -s "$PATTERNS" ]; then
    echo "secret check: $PATTERNS is missing or empty, so nothing could be checked." >&2
    exit 2
fi
case "$1" in
staged)
    # captured first: in a pipe, a failed `git diff` would read as nothing staged
    staged=$(git diff --cached -U0 --diff-filter=ACMR) || exit 2
    printf '%s\n' "$staged" | grep '^+' | grep -E -f "$PATTERNS" >/dev/null
    found=$?
    message="pre-commit: the staged changes contain something shaped like a token; remove it."
    ;;
tree)
    git grep -I -l -E -f "$PATTERNS"
    found=$?
    message="secret check: the files above contain something shaped like a token; remove it."
    ;;
*)
    echo "usage: secret-check.sh staged|tree" >&2
    exit 2
    ;;
esac
case $found in
0)
    echo "$message" >&2
    exit 1
    ;;
1) exit 0 ;;
*)
    echo "secret check: grep failed ($found), so nothing could be checked." >&2
    exit 2
    ;;
esac
