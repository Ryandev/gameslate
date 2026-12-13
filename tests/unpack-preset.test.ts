import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { zipEntries } from '../packages/sdk/build/zip.mjs';
import { unpackPreset } from '../tools/unpack-preset.mjs';

/* yarn build's unpacking of the pinned preset releases (scripts/fetch-presets.mjs) */
const text = (s: string) => Buffer.from(s, 'utf8');
const SYMLINK_MODE = 0o120777;
const PRESET = { id: 'p', version: '1.0.0' };
const made: string[] = [];
const outRoot = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-presets-'));
    made.push(dir);
    return dir;
};
afterEach(() => {
    for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('unpackPreset', () => {
    it("unpacks a release into the plugin's folder, replacing the one there", () => {
        const out = outRoot();
        fs.mkdirSync(path.join(out, 'p'));
        fs.writeFileSync(path.join(out, 'p', 'old.js'), 'last release');
        const zip = zipEntries([
            { name: 'p/manifest.json', data: text('{}') },
            { name: 'p/registry/games/g/manifest.json', data: text('[1]') },
        ]);
        expect(unpackPreset(zip, PRESET, out)).toBe(path.join(out, 'p'));
        expect(fs.existsSync(path.join(out, 'p', 'old.js'))).toBe(false);
        expect(fs.readFileSync(path.join(out, 'p/registry/games/g/manifest.json'), 'utf8')).toBe(
            '[1]',
        );
    });

    it('L6: refuses a symlink entry, naming it, and writes no link', () => {
        const out = outRoot();
        const zip = zipEntries([
            { name: 'p/manifest.json', data: text('{}') },
            {
                name: 'p/THIRD_PARTY_NOTICES.md',
                data: text('../../config.json'),
                mode: SYMLINK_MODE,
            },
        ]);
        expect(() => unpackPreset(zip, PRESET, out)).toThrow(
            /p 1\.0\.0: the release zip is refused: p\/THIRD_PARTY_NOTICES\.md: a symlink/,
        );
        expect(fs.existsSync(path.join(out, 'p', 'THIRD_PARTY_NOTICES.md'))).toBe(false);
    });

    it.each([
        ['p/../../evil.js', /"\.\."/],
        ['/etc/evil.js', /absolute/],
    ])('refuses the entry name %s', (name, problem) => {
        const zip = zipEntries([{ name, data: text('x') }]);
        expect(() => unpackPreset(zip, PRESET, outRoot())).toThrow(problem);
    });

    it.each([
        [
            "another plugin's folder",
            [{ name: 'q/manifest.json', data: text('{}') }],
            /folder is q, not p/,
        ],
        [
            'two folders',
            [
                { name: 'p/manifest.json', data: text('{}') },
                { name: 'q/manifest.json', data: text('{}') },
            ],
            /exactly one folder/,
        ],
        [
            'a loose top-level file',
            [
                { name: 'p/manifest.json', data: text('{}') },
                { name: 'README.md', data: text('x') },
            ],
            /exactly one folder/,
        ],
    ])('refuses a release with %s', (_, entries, problem) => {
        const zip = zipEntries(entries);
        expect(() => unpackPreset(zip, PRESET, outRoot())).toThrow(
            /^p 1\.0\.0: the release zip is refused: /,
        );
        expect(() => unpackPreset(zip, PRESET, outRoot())).toThrow(problem);
    });
});
