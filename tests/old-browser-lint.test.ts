import path from 'node:path';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

/* BROWSER-09: lint refuses a call Safari 15.4 lacks that polyfills.ts doesn't fill. */

const ROOT = path.resolve(import.meta.dirname, '..');
const LINT_BUDGET_MS = 120_000; /* typed lint of one file, with room for a loaded machine */
const eslint = new ESLint({ cwd: ROOT });

async function messages(code: string): Promise<string> {
    const filePath = path.join(ROOT, 'packages/web/src/polyfills.ts');
    const [result] = await eslint.lintText(code, { filePath });
    return (result?.messages ?? []).map(m => m.message).join('\n');
}

describe('calls newer than the browsers the app opens on', { timeout: LINT_BUDGET_MS }, () => {
    it.each([
        'Object.groupBy([1], String)',
        'Promise.withResolvers()',
        'AbortSignal.any([])',
        "URL.parse('x')",
    ])('BROWSER-09: refuses %s', async call => {
        expect(await messages(`export const x = () => ${call};\n`)).toContain('BROWSER-09');
    });

    it.each(["URL.canParse('x')", 'AbortSignal.timeout(1)', 'Object.fromEntries([])'])(
        'BROWSER-09: allows %s, filled or old enough',
        async call => {
            expect(await messages(`export const x = () => ${call};\n`)).not.toContain('BROWSER-09');
        },
    );
});
