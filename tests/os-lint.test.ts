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
const TS_IMPORTS = '@typescript-eslint/no-restricted-imports';
const SYNTAX = 'no-restricted-syntax';

/** The rules that reported an error for `code` linted as `file`. */
async function errorRules(file: string, code: string): Promise<string[]> {
    const [result] = await eslint.lintText(code, { filePath: path.join(root, file) });
    return (result?.messages ?? []).filter(m => m.severity === 2).map(m => m.ruleId ?? '');
}

const DAEMON = 'packages/daemon/src/attach/process-match.ts';
const DEBT = 'packages/daemon/src/game-folders/game-folders.ts';
const PSX = 'packages/sources/src/platforms/psx/psx.ts';
const GENERIC = 'packages/sources/src/memory.ts';
const DRIVE = 'packages/drive/src/common/console-attach.ts';
const LINUX = 'packages/sources/src/os/linux/linux-processes.ts';
const OS_ENTRY = 'packages/sources/src/os/current.ts';
const COMMON = 'packages/sources/src/platforms/common/ram-search.ts';
const WINDOWS = 'packages/sources/src/os/windows/windows-memory.ts';

/* the files that named an OS when the layer landed (#28), under today's paths (they have moved into
 * folders since): the debt list may lose some, never gain */
const DEBT_AT_LANDING = [
    'packages/daemon/src/cli/cli.ts',
    'packages/daemon/src/config/daemon-paths.ts',
    'packages/daemon/src/game-folders/game-folders.ts',
    'packages/daemon/src/ipc-server.ts',
    'packages/daemon/src/server.ts',
];

/* a file that is meant to name no OS: it is there (a moved file leaves a name that checks nothing),
 * and the debt list doesn't hold it */
function offTheDebtList(list: string, file: string): void {
    expect(fs.existsSync(path.join(root, file)), `${file} is not there: it moved`).toBe(true);
    expect(list).not.toContain(file);
}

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
            TS_IMPORTS,
        ],
        [
            'an OS importing the package barrel',
            LINUX,
            "import { PLATFORMS } from '@mabelguide/sources';\nexport const all = PLATFORMS;",
            TS_IMPORTS,
        ],
        [
            'an OS importing another OS dynamically',
            LINUX,
            "export const later = () => import('../windows/windows-os.js');",
            SYNTAX,
        ],
        [
            'the daemon importing an OS folder dynamically',
            DAEMON,
            "export const later = () => import('../../sources/src/os/linux/linux-os.js');",
            SYNTAX,
        ],
        [
            'the daemon importing an OS folder dynamically through a template',
            DAEMON,
            'export const later = (n: string) => import(`../../sources/src/os/linux/${n}.js`);',
            SYNTAX,
        ],
        [
            'a console importing an OS folder dynamically',
            PSX,
            "export const later = () => import('../../os/windows/windows-os.js');",
            SYNTAX,
        ],
        [
            'the generic sources importing an OS folder dynamically',
            GENERIC,
            "export const later = () => import('./os/linux/linux-os.js');",
            SYNTAX,
        ],
        [
            'an OS folder importing a console',
            LINUX,
            "import { RDRAM_BYTES } from '../../platforms/n64/n64.js';\nexport const n = RDRAM_BYTES;",
            TS_IMPORTS,
        ],
        [
            'an OS folder importing the list of platforms',
            LINUX,
            "import { PLATFORMS } from '../../platforms/platform.js';\nexport const all = PLATFORMS;",
            TS_IMPORTS,
        ],
        ['an OS folder naming a console', LINUX, "export const ps3 = 'ps3';", SYNTAX],
        [
            "the OS interface's own files naming a console",
            OS_ENTRY,
            "export const c = 'psx';",
            SYNTAX,
        ],
        [
            "the OS interface's own files importing a console",
            OS_ENTRY,
            "import { RDRAM_BYTES } from '../platforms/n64/n64.js';\nexport const n = RDRAM_BYTES;",
            TS_IMPORTS,
        ],
        [
            'the generic sources naming /proc',
            GENERIC,
            "export const maps = '/proc/1/maps';",
            SYNTAX,
        ],
        [
            'a console shared module naming /proc',
            COMMON,
            'export const mem = (pid: number) => `/proc/${pid}/mem`;',
            SYNTAX,
        ],
        [
            'a daemon file on the debt list naming /proc',
            DEBT,
            "export const maps = '/proc/1/maps';",
            SYNTAX,
        ],
        [
            'a file that left the debt list naming an OS again',
            'packages/daemon/src/attach/own-readers.ts',
            "export const win = process.platform === 'x';",
            SYNTAX,
        ],
        [
            'a file that left the debt list branching on an OS by its id',
            'packages/daemon/src/attach/own-readers.ts',
            "export const win = (os: { id: string }) => os.id === 'windows';",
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
            'a console importing the OS interface',
            PSX,
            "import { processesOf } from '../../os/os.js';\nexport const p = processesOf;",
            IMPORTS,
        ],
        [
            'the daemon asking the barrel for the current OS',
            DAEMON,
            "import { currentOs } from '@mabelguide/sources';\nexport const os = currentOs;",
            IMPORTS,
        ],
    ])(
        'allows %s',
        async (_what, file, code, rule) => {
            expect(await errorRules(file, code)).not.toContain(rule);
        },
        LINT_TIMEOUT_MS,
    );

    it('OSNET-05: the network files name no OS: none is on the debt list', () => {
        const config = fs.readFileSync(path.join(root, 'eslint.config.mjs'), 'utf8');
        const list = /const OS_NAME_DEBT = \[([^\]]*)\]/.exec(config)?.[1] ?? '';
        for (const file of [
            'network/mdns.ts',
            'attach/netcmd-exposure.ts',
            'network/network-access.ts',
        ]) {
            offTheDebtList(list, `packages/daemon/src/${file}`);
        }
    });

    it('OSDESK-06: the desktop files name no OS: none is on the debt list', () => {
        const config = fs.readFileSync(path.join(root, 'eslint.config.mjs'), 'utf8');
        const list = /const OS_NAME_DEBT = \[([^\]]*)\]/.exec(config)?.[1] ?? '';
        for (const file of [
            'cli/commands.ts',
            'config/running-copy.ts',
            'tray/windows-tray.ts',
            'cli/uninstall.ts',
            'problems/daemon-problems.ts',
        ]) {
            offTheDebtList(list, `packages/daemon/src/${file}`);
        }
    });

    it('OSDIR-01: the folder, endpoint and start-up files name no OS: none is on the debt list', () => {
        const config = fs.readFileSync(path.join(root, 'eslint.config.mjs'), 'utf8');
        const list = /const OS_NAME_DEBT = \[([^\]]*)\]/.exec(config)?.[1] ?? '';
        for (const file of ['cli/cli.ts', 'config/daemon-paths.ts', 'ipc-server.ts', 'server.ts']) {
            offTheDebtList(list, `packages/daemon/src/${file}`);
        }
    });

    it('keeps the debt list honest: it only shrinks, and every file on it still names an OS', () => {
        const config = fs.readFileSync(path.join(root, 'eslint.config.mjs'), 'utf8');
        const list = /const OS_NAME_DEBT = \[([^\]]*)\]/.exec(config)?.[1] ?? '';
        const files = [...list.matchAll(/'([^']+)'/g)].map(m => m[1] ?? '');
        expect(files.length).toBeGreaterThan(0);
        /* a new file never joins the list: it asks the Os interface instead */
        expect(files.filter(f => !DEBT_AT_LANDING.includes(f))).toEqual([]);
        for (const file of files) {
            const code = fs
                .readFileSync(path.join(root, file), 'utf8')
                .replace(/\/\*[\s\S]*?\*\//g, '')
                .replace(/^\s*\/\/.*$/gm, '');
            expect(code, `${file} no longer names an OS: take it off OS_NAME_DEBT`).toMatch(
                /process\.platform|'(win32|darwin|linux|windows)'/,
            );
        }
    });
});
