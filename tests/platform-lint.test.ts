import path from 'node:path';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

/*
 * The lint rules that keep consoles apart (docs/platforms.md) fire where they should: code is
 * linted as if it were the named file, and the rule's errors are read back.
 */

const root = path.resolve(import.meta.dirname, '..');
const eslint = new ESLint({ cwd: root });
/* type-aware linting starts a TypeScript service: slow on a loaded machine, not a budget */
const LINT_TIMEOUT_MS = 60_000;

const IMPORTS = '@typescript-eslint/no-restricted-imports';
const SYNTAX = 'no-restricted-syntax';

/** The rules that reported an error for `code` linted as `file`. */
async function errorRules(file: string, code: string): Promise<string[]> {
    const [result] = await eslint.lintText(code, { filePath: path.join(root, file) });
    return (result?.messages ?? []).filter(m => m.severity === 2).map(m => m.ruleId ?? '');
}

const PSX = 'packages/sources/src/platforms/psx/psx.ts';
const COMMON = 'packages/sources/src/platforms/common/code-search.ts';
const DAEMON = 'packages/daemon/src/process-match.ts';

describe('the platform lint rules', () => {
    it.each([
        [
            'a platform re-exporting another',
            PSX,
            "export { RDRAM_BYTES } from '../n64/n64.js';",
            IMPORTS,
        ],
        [
            "a platform importing another's value",
            PSX,
            "import { RDRAM_BYTES } from '../n64/n64.js';\nexport const n = RDRAM_BYTES;",
            IMPORTS,
        ],
        [
            'a platform importing the barrel',
            PSX,
            "import { crc32 } from '@gameslate/sources';\nexport const c = crc32;",
            IMPORTS,
        ],
        [
            'a platform importing the list of platforms',
            PSX,
            "import { PLATFORMS } from '../platform.js';\nexport const all = PLATFORMS;",
            IMPORTS,
        ],
        [
            'a platform importing another dynamically',
            PSX,
            "export const later = () => import('../n64/n64.js');",
            SYNTAX,
        ],
        [
            'common/ importing a platform',
            COMMON,
            "import { RDRAM_BYTES } from '../n64/n64.js';\nexport const n = RDRAM_BYTES;",
            IMPORTS,
        ],
        [
            'the daemon importing the consoles entry',
            DAEMON,
            "import { n64Platform } from '@gameslate/sources/consoles';\nexport const p = n64Platform;",
            IMPORTS,
        ],
        ['the daemon naming a console', DAEMON, 'export const n64 = 1;', SYNTAX],
        [
            'the daemon naming a console by another name',
            DAEMON,
            "export const s = 'PlayStation';",
            SYNTAX,
        ],
    ])(
        'refuses %s',
        async (_what, file, code, rule) => {
            expect(await errorRules(file, code)).toContain(rule);
        },
        LINT_TIMEOUT_MS,
    );

    it(
        "lets a platform take the interface's types",
        async () => {
            const code =
                "import type { Platform } from '../platform.js';\nexport type P = Platform;";
            expect(await errorRules(PSX, code)).toEqual([]);
        },
        LINT_TIMEOUT_MS,
    );
});
