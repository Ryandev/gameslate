import fs from 'node:fs';
import path from 'node:path';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

/*
 * The lint rules that keep operating systems apart (docs/os.md) fire where they should: code is
 * linted as if it were the named file, and the rule's errors are read back. Mirrors
 * platform-lint.test.ts, one TypeScript service per file.
 */

const root = path.resolve(import.meta.dirname, '..');
const eslint = new ESLint({ cwd: root });
/* type-aware linting starts a TypeScript service: slow on a loaded machine, not a budget */
const LINT_TIMEOUT_MS = 60_000;

const IMPORTS = 'no-restricted-imports';
const SYNTAX = 'no-restricted-syntax';

/** The rules that reported an error for `code` linted as `file`. */
async function errorRules(file: string, code: string): Promise<string[]> {
    const [result] = await eslint.lintText(code, { filePath: path.join(root, file) });
    return (result?.messages ?? []).filter(m => m.severity === 2).map(m => m.ruleId ?? '');
}

const DAEMON = 'packages/daemon/src/process-match.ts';
const DAEMON_TEST = 'packages/daemon/src/process-match.test.ts';
const DEBT = 'packages/daemon/src/cli-commands.ts';
const PSX = 'packages/sources/src/platforms/psx/psx.ts';
const GENERIC = 'packages/sources/src/memory.ts';
const DRIVE = 'packages/drive/src/common/console-attach.ts';
const LINUX = 'packages/sources/src/os/linux/linux-processes.ts';
const WINDOWS = 'packages/sources/src/os/windows/windows-memory.ts';

describe('the OS lint rules', () => {
    it.each([
        [
            "the daemon importing an OS's folder",
            DAEMON,
            "import { linuxOs } from '../../sources/src/os/linux/linux-os.js';\nexport const o = linuxOs;",
            IMPORTS,
        ],
        [
            "a console importing an OS's folder",
            PSX,
            "import { linuxOs } from '../../os/linux/linux-os.js';\nexport const o = linuxOs;",
            IMPORTS,
        ],
        [
            "the generic sources importing an OS's folder",
            GENERIC,
            "import { linuxProcesses } from './os/linux/linux-processes.js';\nexport const p = linuxProcesses;",
            IMPORTS,
        ],
        [
            "drive importing an OS's folder",
            DRIVE,
            "import { windowsOs } from '../../../sources/src/os/windows/windows-os.js';\nexport const o = windowsOs;",
            IMPORTS,
        ],
        [
            'an OS importing another OS',
            WINDOWS,
            "import { linuxOs } from '../linux/linux-os.js';\nexport const o = linuxOs;",
            IMPORTS,
        ],
        [
            'an OS importing the package barrel',
            LINUX,
            "import { PLATFORMS } from '@gameslate/sources';\nexport const all = PLATFORMS;",
            IMPORTS,
        ],
        [
            'an OS importing another OS dynamically',
            LINUX,
            "export const later = () => import('../windows/windows-os.js');",
            SYNTAX,
        ],
        ['the daemon naming /proc', DAEMON, "export const maps = '/proc/1/maps';", SYNTAX],
        [
            'the daemon naming /proc in a template',
            DAEMON,
            'export const mem = (pid: number) => `/proc/${pid}/mem`;',
            SYNTAX,
        ],
        [
            'a console naming /proc',
            PSX,
            'export const env = (pid: number) => `/proc/${pid}/environ`;',
            SYNTAX,
        ],
        [
            "another OS's folder naming /proc",
            WINDOWS,
            "export const maps = '/proc/1/maps';",
            SYNTAX,
        ],
        [
            'the daemon branching on process.platform',
            DAEMON,
            "export const win = process.platform === 'x';",
            SYNTAX,
        ],
        [
            'the daemon naming an operating system',
            DAEMON,
            "export const win = (p: string) => p === 'win32';",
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
            'the Linux folder naming /proc',
            LINUX,
            'export const mem = (pid: number) => `/proc/${pid}/mem`;',
            SYNTAX,
        ],
        [
            'a daemon file still on the debt list naming an OS',
            DEBT,
            "export const win = process.platform === 'win32';",
            SYNTAX,
        ],
        [
            'a daemon test naming an OS',
            DAEMON_TEST,
            "export const win = process.platform === 'win32';",
            SYNTAX,
        ],
        [
            'a console importing the OS interface',
            PSX,
            "import { processesOf } from '../../os/os.js';\nexport const p = processesOf;",
            IMPORTS,
        ],
        [
            'the daemon asking the barrel for the current OS',
            DAEMON,
            "import { currentOs } from '@gameslate/sources';\nexport const os = currentOs;",
            IMPORTS,
        ],
    ])(
        'allows %s',
        async (_what, file, code, rule) => {
            expect(await errorRules(file, code)).not.toContain(rule);
        },
        LINT_TIMEOUT_MS,
    );

    it('keeps the debt list honest: every file on it still names an OS', () => {
        const config = fs.readFileSync(path.join(root, 'eslint.config.mjs'), 'utf8');
        const list = /const OS_NAME_DEBT = \[([^\]]*)\]/.exec(config)?.[1] ?? '';
        const files = [...list.matchAll(/'([^']+)'/g)].map(m => m[1] ?? '');
        expect(files.length).toBeGreaterThan(0);
        for (const file of files) {
            const text = fs.readFileSync(path.join(root, file), 'utf8');
            expect(text, `${file} no longer names an OS: take it off OS_NAME_DEBT`).toMatch(
                /process\.platform|'(win32|darwin|linux)'/,
            );
        }
    });
});
