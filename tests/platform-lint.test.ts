import path from 'node:path';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

/*
 * The lint rules that keep consoles apart (docs/platforms.md), and the web app's rules for the AI
 * key and HTML (docs/architecture.md "Honest Trust Model"), fire where they should: code is
 * linted as if it were the named file, and the rule's errors are read back. One file, so one
 * TypeScript service: two linting at once in a loaded check timed a worker out (2026-12-12).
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
const DAEMON = 'packages/daemon/src/attach/process-match.ts';
const DRIVE_N64 = 'packages/drive/src/n64/tas-run.ts';
const DRIVE_N64_TEST = 'packages/drive/src/n64/tas-run.test.ts';
const DRIVE_COMMON = 'packages/drive/src/common/find.ts';
const DRIVE_COMMON_TEST = 'packages/drive/src/common/find.test.ts';
const DRIVE_PSX = 'packages/drive/src/psx/psx-attract.ts';
const PSX_ENTRY = 'packages/sources/src/consoles/psx.ts';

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
            "import { crc32 } from '@mabelguide/sources';\nexport const c = crc32;",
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
            "import { n64Platform } from '@mabelguide/sources/consoles';\nexport const p = n64Platform;",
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
            "import { readScreen } from '@mabelguide/sources/consoles';\nexport const r = readScreen;",
            IMPORTS,
        ],
        [
            "the daemon importing a console's entry",
            DAEMON,
            "import { psxPlatform } from '@mabelguide/sources/consoles/psx';\nexport const p = psxPlatform;",
            IMPORTS,
        ],
        [
            "drive's console folder importing the consoles entry",
            DRIVE_N64,
            "import { readScreen } from '@mabelguide/sources/consoles';\nexport const r = readScreen;",
            IMPORTS,
        ],
        [
            "drive's console folder importing another console's sources",
            DRIVE_PSX,
            "import { readScreen } from '@mabelguide/sources/consoles/n64';\nexport const r = readScreen;",
            IMPORTS,
        ],
        [
            "drive's console folder importing another console's sources dynamically",
            DRIVE_PSX,
            "export const later = () => import('@mabelguide/sources/consoles/n64');",
            SYNTAX,
        ],
        [
            "drive's console folder importing the commands dynamically",
            DRIVE_N64,
            "export const later = () => import('../drive.js');",
            SYNTAX,
        ],
        [
            "drive's console folder importing the drive package",
            DRIVE_N64,
            "import { runDrive } from '@mabelguide/drive';\nexport const r = runDrive;",
            IMPORTS,
        ],
        [
            "drive's console test importing another console dynamically",
            DRIVE_N64_TEST,
            "export const later = () => import('../psx/psx-attract.js');",
            SYNTAX,
        ],
        [
            "drive's common/ test importing a console's folder dynamically",
            DRIVE_COMMON_TEST,
            'export const later = () => import(`../n64/${"bk2"}.js`);',
            SYNTAX,
        ],
        [
            "drive's common/ importing a console's sources",
            DRIVE_COMMON,
            "import { psxPlatform } from '@mabelguide/sources/consoles/psx';\nexport const p = psxPlatform;",
            IMPORTS,
        ],
        [
            "drive's common/ importing a console's folder dynamically",
            DRIVE_COMMON,
            "export const later = () => import('../psx/psx-attract.js');",
            SYNTAX,
        ],
        [
            "drive's common/ importing the consoles entry dynamically",
            DRIVE_COMMON,
            "export const later = () => import('@mabelguide/sources/consoles');",
            SYNTAX,
        ],
        [
            "drive's common/ importing the commands dynamically",
            DRIVE_COMMON,
            "export const later = () => import('../drive.js');",
            SYNTAX,
        ],
        [
            "drive's common/ naming a console",
            DRIVE_COMMON,
            "export const byteOrder = { psx: 'little' };",
            SYNTAX,
        ],
        [
            "drive's common/ naming a game",
            DRIVE_COMMON,
            "export const game = 'perfect-dark';",
            SYNTAX,
        ],
        [
            "a console's entry carrying another console",
            PSX_ENTRY,
            "export * from '../platforms/n64/n64.js';",
            IMPORTS,
        ],
        [
            "a platform's test importing another platform dynamically",
            'packages/sources/src/platforms/psx/psx.test.ts',
            "export const later = () => import('../n64/n64.js');",
            SYNTAX,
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
            "import { readScreen } from '@mabelguide/sources/consoles/n64';\nexport const r = readScreen;",
        ],
        [
            "drive's PlayStation folder importing its console's sources",
            DRIVE_PSX,
            "import { PSX_RAM_BYTES } from '@mabelguide/sources/consoles/psx';\nexport const n = PSX_RAM_BYTES;",
        ],
        [
            "drive's console test running the commands",
            DRIVE_N64_TEST,
            "import { runDrive } from '../drive.js';\nexport const r = runDrive;",
        ],
        [
            "drive's common/ reaching consoles through PLATFORMS",
            DRIVE_COMMON,
            "import { PLATFORMS } from '@mabelguide/sources';\nexport const all = PLATFORMS;",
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

/** The messages of the rule that reported errors for `code` linted as `file`. */
async function syntaxErrors(file: string, code: string): Promise<string[]> {
    const [result] = await eslint.lintText(code, { filePath: path.join(root, file) });
    return (result?.messages ?? [])
        .filter(m => m.severity === 2 && m.ruleId === SYNTAX)
        .map(m => m.message);
}

const DOOR = 'packages/web/src/ai/ai-settings.ts';
const SETTINGS = 'packages/web/src/panels/AiSection.tsx';
const STREAM = 'packages/web/src/ai/llm-stream.ts';

describe('the one door for the AI key', () => {
    it.each([
        ['reading the key', STREAM, 'export const f = (s: { apiKey: string }) => s.apiKey;'],
        [
            'destructuring it',
            SETTINGS,
            'export const f = ({ apiKey }: { apiKey: string }) => apiKey;',
        ],
        ['picking it in a type', STREAM, "export type K = Pick<{ apiKey: string }, 'apiKey'>;"],
        [
            'reading the stored settings',
            SETTINGS,
            "export const raw = localStorage.getItem('mabel.llmSettings');",
        ],
    ])(
        'SETTINGS-24: refuses %s outside ai-settings.ts',
        async (_what, file, code) => {
            expect(await syntaxErrors(file, code)).toEqual(
                expect.arrayContaining([expect.stringMatching(/one door/)]),
            );
        },
        LINT_TIMEOUT_MS,
    );

    it(
        'SETTINGS-24: lets ai-settings.ts itself read it',
        async () => {
            const code = 'export const f = (s: { apiKey: string }) => s.apiKey;';
            expect(await syntaxErrors(DOOR, code)).toEqual([]);
        },
        LINT_TIMEOUT_MS,
    );
});

describe('text is never rendered as HTML', () => {
    it.each([
        [
            'dangerouslySetInnerHTML',
            'packages/web/src/panels/AiHelp.tsx',
            'export const N = (p: { t: string }) => <p dangerouslySetInnerHTML={{ __html: p.t }} />;',
        ],
        [
            'innerHTML',
            'packages/web/src/map/floorplan.ts',
            'export const f = (e: Element, t: string) => { e.innerHTML = t; };',
        ],
        [
            'insertAdjacentHTML',
            DOOR,
            "export const f = (e: Element, t: string) => e.insertAdjacentHTML('beforeend', t);",
        ],
    ])(
        'SETTINGS-30: refuses %s in the web app',
        async (_what, file, code) => {
            expect(await syntaxErrors(file, code)).toEqual(
                expect.arrayContaining([expect.stringMatching(/never as HTML/)]),
            );
        },
        LINT_TIMEOUT_MS,
    );
});
