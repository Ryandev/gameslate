import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SIGNED_KINDS } from '../deploy/linux/verify-release.mjs';
import { SIGNED_KINDS as TOOL_KINDS } from '../tools/update-signing.mjs';

/*
 * PLUGINS-107: the signed plugin list of #547 is gone (#1434). Nothing in Mabel asks the network
 * for it, nothing reads or writes its files, its signing label is retired, and the release it
 * came on and its workflow steps have no code left. Read from the tracked and new files
 * (testing.md "Policy scans"); a release already made stays on GitHub, unread.
 */
const ROOT = path.resolve(import.meta.dirname, '..');
const SELF = 'tests/no-signed-list.test.ts';

const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
    cwd: ROOT,
    encoding: 'utf8',
})
    .split('\n')
    .filter(f => f !== '' && fs.existsSync(path.join(ROOT, f)));

/* code and configuration; Markdown, the specs and the captured older installs' files tell history */
const CODE = /\.(ts|tsx|mjs|mts|js|json|ya?ml|sh|iss|cmd|ps1)$/;
const scanned = files.filter(
    f =>
        CODE.test(f) &&
        f !== SELF &&
        !f.startsWith('docs/') &&
        !f.startsWith('tests/fixtures/') &&
        !f.includes('node_modules/') &&
        !f.endsWith('yarn.lock'),
);

/* written in pieces so this file is not one of the places it looks */
const OLD_WORDS = [
    ['the list file', ['plugin-list', '.json'].join('')],
    ['its release folder', ['releases/download/plugin', 'list'].join('-')],
    ['its signing label', ['mabel-plugin', 'list-v1'].join('-')],
    ['its state file', ['plugin-list', 'state'].join('-')],
    ['its last-check file', ['plugin-list', 'last-check'].join('-')],
    ['its source folder', ['/plugin', 'list/'].join('-')],
    ['its tag rule', ['plugin-list', '*'].join('-')],
] as const;

describe('the signed plugin list is gone (PLUGINS-107)', () => {
    it.each(OLD_WORDS)('PLUGINS-107: no code or workflow names %s', (_name, word) => {
        const holders = scanned.filter(f =>
            fs.readFileSync(path.join(ROOT, f), 'utf8').includes(word),
        );
        expect(holders).toEqual([]);
    });

    it('PLUGINS-107: the list’s folder and its test helper are not there', () => {
        expect(files.filter(f => f.startsWith('packages/daemon/src/plugin-list/'))).toEqual([]);
        expect(files).not.toContain('packages/daemon/src/testing/plugin-list-release.ts');
    });

    it('PLUGINS-107: the label of the list is retired: no signing kind of the installer or the tools holds it (the daemon’s own copy is held by the scan above)', () => {
        const label = ['mabel-plugin', 'list-v1'].join('-');
        expect(Object.values(SIGNED_KINDS)).not.toContain(label);
        expect(Object.values(TOOL_KINDS)).not.toContain(label);
        expect(Object.keys(SIGNED_KINDS)).not.toContain('pluginList');
        expect(Object.keys(TOOL_KINDS)).not.toContain('pluginList');
    });
});
