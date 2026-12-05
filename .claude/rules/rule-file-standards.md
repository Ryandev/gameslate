---
description: How to write and maintain files in .claude/rules
paths:
    - '.claude/**'
---

# Rule file standards

- One topic per file. Frontmatter `description` (one line) is required. `paths` (globs) is
  optional: a rule with `paths` applies only to those files, and one without applies everywhere.
- State the rule, then the *why*, in as few words as carry it. Examples beat abstractions.
- Rules are for things an agent or developer would otherwise get wrong. Don't restate what lint,
  the compiler or a test already enforces. Point at the enforcing check instead.
- When a mistake is caught, prefer adding the rule **and** a check (lint selector, test) over
  the rule alone.
- `CLAUDE.md` holds the short, always-relevant list. Detail lives here.
