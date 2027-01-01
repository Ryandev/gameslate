import path from 'node:path';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

/* Chained ternaries (#1440, rule 1): an error outside the web app, a warning there, and left
 * out of tests. */

const ROOT = path.resolve(import.meta.dirname, '..');
const LINT_BUDGET_MS = 120_000; /* typed lint of one file, with room for a loaded machine */
const eslint = new ESLint({ cwd: ROOT });
const CHAINED = "export const label = (n: number) => (n > 1 ? 'many' : n > 0 ? 'one' : 'none');\n";
const SINGLE = "export const label = (n: number) => (n > 0 ? 'some' : 'none');\n";

async function severity(code: string, file: string): Promise<number | undefined> {
    const [result] = await eslint.lintText(code, { filePath: path.join(ROOT, file) });
    return result?.messages.find(m => m.ruleId === 'no-nested-ternary')?.severity;
}

describe('chained ternaries', { timeout: LINT_BUDGET_MS }, () => {
    it.each([
        'packages/sdk/src/index.ts',
        'packages/sources/src/index.ts',
        'packages/drive/src/drive.ts',
        'packages/daemon/src/index.ts',
        'tools/eslint-plugin-mabel.mjs',
    ])('refuses one in %s', async file => {
        expect(await severity(CHAINED, file)).toBe(2);
    });

    it('only warns in the web app, until its own pass', async () => {
        expect(await severity(CHAINED, 'packages/web/src/polyfills.ts')).toBe(1);
    });

    it('leaves tests alone', async () => {
        expect(await severity(CHAINED, 'tests/lint-caps.test.ts')).toBeUndefined();
    });

    it('allows a single ternary', async () => {
        expect(await severity(SINGLE, 'packages/sdk/src/index.ts')).toBeUndefined();
    });
});
