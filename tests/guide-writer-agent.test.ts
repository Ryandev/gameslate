import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

/* The core's copy lets an agent started from this repo (the lead's session) brief guide-writer
 * by name: agent types come from the session's own .claude/agents. Until 2026-12-15 only the
 * plugin repos had it, so a guide written from the core never used it. */
describe('guide-writer agent', () => {
    it("the core's copy is the sdk template's", () => {
        const read = (p: string) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
        expect(read('.claude/agents/guide-writer.md')).toBe(
            read('packages/sdk/template/claude/agents/guide-writer.md'),
        );
    });
});
