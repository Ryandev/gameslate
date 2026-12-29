import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RELEASE_FILES } from '../tools/package-release.mjs';
import { TESTER_FILES } from '../tools/package-windows-tester.mjs';

/*
 * PLUGINS-88: an artifact we package holds no plugin, so each has a writer of the
 * choice file `plugins-wanted.json` or a new install has no plugins and fetches none. A new
 * `tools/package-*.mjs` that is not in the table fails, so a new artifact says how it gets them.
 */

const repoRoot = path.resolve(import.meta.dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

/* Each packer: whether the artifact holds plugin folders, the file that writes the choice, and
 * what that file must say. */
const ARTIFACTS: Array<{
    packer: string;
    name: string;
    files: ReadonlyArray<readonly [string, string]>;
    writer: { file: string; also?: string[]; says: RegExp };
}> = [
    {
        packer: 'package-windows-tester.mjs',
        name: "the Windows tester's zip",
        files: TESTER_FILES,
        writer: { file: 'tools/package-windows-tester.mjs', says: /plugins-wanted\.json/ },
    },
    {
        packer: 'package-windows-installer.mjs',
        name: 'the Windows installer',
        /* built from the zip's folder, so it holds what the zip holds */
        files: TESTER_FILES,
        writer: { file: 'deploy/windows/GameSlate.iss', says: /plugins-wanted\.json/ },
    },
    {
        packer: 'package-release.mjs',
        name: 'the Linux tarball',
        files: RELEASE_FILES,
        writer: {
            file: 'deploy/linux/install.sh',
            also: ['deploy/linux/install-release.sh'],
            says: /plugins-wanted\.json/,
        },
    },
];

const holdsPlugins = (files: ReadonlyArray<readonly [string, string]>) =>
    files.some(([from, to]) => /(^|\/)plugins(\/|$)/.test(from) || /(^|\/)plugins(\/|$)/.test(to));

describe('PLUGINS-88: every artifact holds plugins or has a writer of the choice', () => {
    it('PLUGINS-88: every packer in tools/ is in the table', () => {
        const packers = fs
            .readdirSync(path.join(repoRoot, 'tools'))
            .filter(f => /^package-.*\.mjs$/.test(f))
            .sort();
        expect(ARTIFACTS.map(a => a.packer).sort()).toEqual(packers);
    });

    it.each(ARTIFACTS)('PLUGINS-88: $name holds no plugin, so something writes the choice', a => {
        expect(holdsPlugins(a.files)).toBe(false);
        expect([a.writer.file, ...(a.writer.also ?? [])].map(read).join('\n')).toMatch(
            a.writer.says,
        );
    });
});
