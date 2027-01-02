import path from 'node:path';
import { ESLint } from 'eslint';
import { expect, describe, it } from 'vitest';

/*
 * The real config reports a chained ternary and a one-letter name in every kind of file (#1440,
 * .claude/rules/code-quality.md). Switched off, each would count 0, which every cap lets through.
 */

const root = path.resolve(import.meta.dirname, '..');
const eslint = new ESLint({ cwd: root });
/* type-aware linting starts a TypeScript service: slow on a loaded machine, not a budget */
const LINT_TIMEOUT_MS = 60_000;

const RULES = ['no-nested-ternary', 'id-length', 'mabel/short-name'];
const CODE = `export const chained = count => count > 2 ? 'many' : count > 1 ? 'two' : 'one';
export const bracketed = count => count > 2 ? 'many' : (count > 1 ? 'two' : 'one');
export const shortName = n => n + 1;
export const shortField = ({ s }) => s + 1;
export const allowed = (x, y, z, _) => (x > y ? x : z);
export const placed = ({ x, y }) => x + y;
`;
const REPORTED = [
    'no-nested-ternary at 1',
    'no-nested-ternary at 2',
    'id-length at 3',
    'mabel/short-name at 4',
];
const WARNING = 1;
const ERROR = 2;

describe('code a person can read, in the real lint config', () => {
    it.each([
        ['a package', 'packages/sdk/src/index.ts', WARNING],
        ['a tool', 'tools/lint-caps.mjs', WARNING],
        ['a script', 'scripts/bundle-daemon.mjs', ERROR],
        ['the deploy folder', 'deploy/gs-shortcuts.mjs', WARNING],
        ['a test', 'tests/readable-lint.test.ts', WARNING],
    ])(
        '%s: each is reported, and x, y, z and _ are not',
        async (_kind, file, severity) => {
            const [result] = await eslint.lintText(CODE, { filePath: path.join(root, file) });
            const ours = (result?.messages ?? []).filter(problem =>
                RULES.includes(problem.ruleId ?? ''),
            );
            expect(ours.map(problem => `${problem.ruleId} at ${problem.line}`)).toEqual(REPORTED);
            expect(new Set(ours.map(problem => problem.severity))).toEqual(new Set([severity]));
        },
        LINT_TIMEOUT_MS,
    );
});
