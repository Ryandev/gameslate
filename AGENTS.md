# Agent instructions

This file is for non-Claude agents (Gemini / Antigravity, Codex, others). The project's agent
guidance lives in one place:

1. Read `CLAUDE.md` first. It covers commands, key rules, and when-things-go-wrong.
2. Before implementing, read the relevant `.claude/rules/*.md`. Each file's frontmatter `paths`
   says which files it governs.
3. Review lenses in `.claude/agents/review-*.md` are plain prompts. Any agent can apply them to a
   diff.

Do not duplicate rules here: update `CLAUDE.md` or `.claude/rules/` so every agent benefits.
