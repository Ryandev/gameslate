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
const DRIVE_N64 = 'packages/drive/src/n64/tas-run.ts';
const DRIVE_N64_TEST = 'packages/drive/src/n64/tas-run.test.ts';
const DRIVE_COMMON = 'packages/drive/src/common/find.ts';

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
        [
            "drive's console folder importing another's",
            DRIVE_N64,
            "import { x } from '../psx/psx-attract.js';\nexport const y = x;",
            IMPORTS,
        ],
        [
            "drive's console folder importing another's dynamically",
            DRIVE_N64,
            "export const later = () => import('../psx/psx-attract.js');",
            SYNTAX,
        ],
        [
            "drive's console folder importing the commands",
            DRIVE_N64,
            "import { runDrive } from '../drive.js';\nexport const r = runDrive;",
            IMPORTS,
        ],
        [
            "drive's console test importing another console's folder",
            DRIVE_N64_TEST,
            "import { x } from '../psx/psx-attract.js';\nexport const y = x;",
            IMPORTS,
        ],
        [
            "drive's common/ importing a console's folder",
            DRIVE_COMMON,
            "import { readBk2 } from '../n64/bk2.js';\nexport const r = readBk2;",
            IMPORTS,
        ],
        [
            "drive's common/ importing the consoles entry",
            DRIVE_COMMON,
            "import { readScreen } from '@gameslate/sources/consoles';\nexport const r = readScreen;",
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

    it.each([
        [
            "drive's console folder importing common/",
            DRIVE_N64,
            "import { RAM_BASE } from '../common/find.js';\nexport const b = RAM_BASE;",
        ],
        [
            "drive's console folder importing its console's sources",
            DRIVE_N64,
            "import { readScreen } from '@gameslate/sources/consoles';\nexport const r = readScreen;",
        ],
        [
            "drive's console test running the commands",
            DRIVE_N64_TEST,
            "import { runDrive } from '../drive.js';\nexport const r = runDrive;",
        ],
        [
            "drive's common/ reaching consoles through PLATFORMS",
            DRIVE_COMMON,
            "import { PLATFORMS } from '@gameslate/sources';\nexport const all = PLATFORMS;",
        ],
    ])(
        'allows %s',
        async (_what, file, code) => {
            expect(await errorRules(file, code)).not.toContain(IMPORTS);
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
