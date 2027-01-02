import path from 'node:path';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

/*
 * SHELL-82: a sign typed in a button stands where its font puts it, so lint refuses one in the web
 * app. Code is linted as if it were the named file (as in os-lint.test.ts).
 */

const root = path.resolve(import.meta.dirname, '..');
const eslint = new ESLint({ cwd: root });
/* type-aware linting starts a TypeScript service: slow on a loaded machine, not a budget */
const LINT_TIMEOUT_MS = 60_000;

/** What the sign rule says of a button, or another element, holding `inside`. */
async function saidOf(element: string, inside: string): Promise<number> {
    const code = `export const Sign = () => (\n    <${element}>\n        ${inside}\n    </${element}>\n);\n`;
    const filePath = path.join(root, 'packages/web/src/panels/ShellChrome.tsx');
    const [result] = await eslint.lintText(code, { filePath });
    return (result?.messages ?? []).filter(message => message.message.includes('SHELL-82')).length;
}

describe('a sign in a button is drawn, not typed', () => {
    it(
        'SHELL-82: refuses a typed +, × or arrow as all a button holds',
        async () => {
            for (const sign of ['+', '×', '−', '✕', '›', '▾'])
                expect(await saidOf('button', sign), sign).toBe(1);
        },
        LINT_TIMEOUT_MS,
    );

    it(
        'SHELL-82: leaves words, an icon, and a sign that is no button',
        async () => {
            expect(await saidOf('button', 'Add +')).toBe(0);
            expect(await saidOf('button', '<svg />')).toBe(0);
            expect(await saidOf('span', '+')).toBe(0);
        },
        LINT_TIMEOUT_MS,
    );
});
