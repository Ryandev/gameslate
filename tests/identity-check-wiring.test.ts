import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { readDeclared } from '../tools/identity-check.mjs';

/* where the core runs the identity check (docs/specs/identity-check.md); `identity-check.test.ts`
 * holds the check itself and is the plugin template's too */

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');

describe('where the identity check runs', () => {
    it('IDENT-10: CI runs it over the range the token check uses', () => {
        const ci = read('.github/workflows/ci.yml');
        expect(ci).toContain('node tools/identity-check.mjs range "$range"');
        /* the same three-way choice of range as the token check's step */
        const ranges = ci.match(/else range=HEAD; fi/g) ?? [];
        expect(ranges).toHaveLength(2);
    });

    it('IDENT-10: the pre-commit hook runs it on the pending identity, before the pin check', () => {
        const hook = read('.githooks/pre-commit');
        const ident = hook.indexOf('node tools/identity-check.mjs ident || exit 1');
        expect(ident).toBeGreaterThan(-1);
        expect(ident).toBeLessThan(hook.indexOf('demo-stamp.mjs check-staged'));
    });

    it('IDENT-10: check-and-commit runs it before the check starts', () => {
        const tool = read('tools/check-and-commit.mjs');
        expect(tool).toContain("from './identity-check.mjs'");
        expect(tool.indexOf('identityProblem(parsed.message')).toBeLessThan(
            tool.indexOf('const result = checkAndCommit('),
        );
    });

    it('IDENT-10: the repo’s own .mailmap declares the noreply address and Claude, no personal one', () => {
        expect(
            readDeclared(ROOT)
                .map(d => d.email)
                .sort(),
        ).toEqual(['923567+Ryandev@users.noreply.github.com', 'noreply@anthropic.com']);
    });
});
