#!/bin/sh
# Refuses text shaped like a token: in the staged changes (`staged`, run by the pre-commit hook),
# in every tracked file (`tree`, run by CI), or in the lines a range of commits added
# (`range <rev-range>`, run by CI over a push or a pull request, so a key added and removed again
# in one push is still caught). The shapes are secret-patterns.ere beside this file, one extended
# regex a line, no comments or blank lines (a blank line would match everything): npm, GitHub,
# Anthropic, OpenRouter, OpenAI and Google keys (security audit 2026-12-12, L5).
# It names files, never what matched. Exit 0 clean, 1 found, 2 it couldn't check.
# Diffs are read raw (no colour, external diff or textconv, binary files as text), whatever the
# user's git config says. Out of reach: text in UTF-16 or another wide encoding, whose NUL bytes
# split a key apart.
# The core's tools/ and the plugin template's carry the same file (the template test).
PATTERNS="$(dirname "$0")/secret-patterns.ere"
if [ ! -s "$PATTERNS" ]; then
    echo "secret check: $PATTERNS is missing or empty, so nothing could be checked." >&2
    exit 2
fi
RAW="--no-color --no-ext-diff --no-textconv -a -U0 --diff-filter=ACMR"

# the added lines of a diff, read whole first (in a pipe, a failed git would read as clean), and
# grepped as text (-a): a binary file in the diff would otherwise hide every line after it
added_lines_match() {
    diff=$("$@") || exit 2
    printf '%s\n' "$diff" | grep -a '^+' | grep -a -E -f "$PATTERNS" >/dev/null
}

case "$1" in
staged)
    # shellcheck disable=SC2086
    added_lines_match git diff --cached $RAW
    found=$?
    message="pre-commit: the staged changes contain something shaped like a token; remove it."
    ;;
tree)
    # binary files too (no -I): a .gitattributes `binary` or `-diff` line mustn't hide a key
    git grep -l -E -f "$PATTERNS"
    found=$?
    message="secret check: the files above contain something shaped like a token; remove it."
    ;;
range)
    if [ -z "$2" ]; then
        echo "usage: secret-check.sh range <rev-range>" >&2
        exit 2
    fi
    # shellcheck disable=SC2086
    added_lines_match git log -p --format= $RAW "$2" --
    found=$?
    message="secret check: a commit in $2 adds something shaped like a token; remove it from the history."
    ;;
*)
    echo "usage: secret-check.sh staged|tree|range <rev-range>" >&2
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
