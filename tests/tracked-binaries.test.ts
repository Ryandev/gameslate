import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALLOWED, findBinaries, sniffBinary } from '../tools/tracked-binaries.mjs';

/*
 * No pictures, sound, archives, ROMs or PDFs in the repo that we didn't make (.claude/rules/data-licensing.md),
 * found by their first bytes, so a `.txt` that is really a PNG still fails (TEMPLATE-16, #306).
 * `tests/tracked-documents.test.ts` is the name-based half.
 *
 * The same file is the core's `tests/tracked-binaries.test.ts` and the plugin template's
 * `plugin/tracked-binaries.test.ts`; the template test fails when they differ.
 */

/* the tracked paths and the new ones git doesn't ignore (testing.md, "Policy scans") */
function repoPaths(root: string, env: NodeJS.ProcessEnv = process.env): string[] {
    return execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
        cwd: root,
        encoding: 'utf8',
        env,
    })
        .split('\0')
        .filter(Boolean);
}

const ROOT = execFileSync('git', ['rev-parse', '--show-toplevel'], {
    cwd: import.meta.dirname,
    encoding: 'utf8',
}).trim();

/* a temporary repo's git calls take none of the GIT_* a pre-commit hook sets, which name the outer repo */
const outsideGit = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
);

const riff = (form: string) => [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, ...Buffer.from(form, 'latin1')];
const HEADS: [string, number[]][] = [
    ['png', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
    ['jpeg', [0xff, 0xd8, 0xff, 0xe0]],
    ['gif', [...Buffer.from('GIF89a')]],
    ['ico', [0, 0, 1, 0, 1, 0]],
    ['webp', riff('WEBP')],
    ['wav', riff('WAVE')],
    ['avi', riff('AVI ')],
    ['riff', riff('ABCD')],
    ['ogg', [...Buffer.from('OggS')]],
    ['flac', [...Buffer.from('fLaC')]],
    ['mp3', [...Buffer.from('ID3')]],
    ['mp3', [0xff, 0xfb, 0x90, 0x00]],
    ['zip', [...Buffer.from('PK'), 3, 4]],
    ['zip', [...Buffer.from('PK'), 5, 6]],
    ['7z', [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]],
    ['gzip', [0x1f, 0x8b, 8]],
    ['rar', [...Buffer.from('Rar!'), 0x1a, 7]],
    ['pdf', [...Buffer.from('%PDF-1.7')]],
    ['nes', [...Buffer.from('NES'), 0x1a]],
    ['n64-rom', [0x80, 0x37, 0x12, 0x40]],
    ['n64-rom', [0x37, 0x80, 0x40, 0x12]],
    ['n64-rom', [0x40, 0x12, 0x37, 0x80]],
];

describe('tracked binaries', () => {
    it.each(HEADS)('TEMPLATE-16: %s is recognised by its first bytes', (kind, bytes) => {
        expect(sniffBinary(Uint8Array.from(bytes))).toBe(kind);
    });

    it('TEMPLATE-16: text, JSON, SVG and an empty file are not binaries', () => {
        for (const text of [
            '',
            'NE',
            '{"a":1}',
            '<svg xmlns="http://www.w3.org/2000/svg"/>',
            '# PK\n',
        ])
            expect(sniffBinary(Buffer.from(text))).toBeUndefined();
    });

    it('TEMPLATE-16: a file is judged by its bytes, not its name, and the allowlist spares our own pictures', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-tracked-binaries-'));
        try {
            execFileSync('git', ['init', '-q'], { cwd: dir, env: outsideGit });
            const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
            fs.mkdirSync(path.join(dir, 'tests/ui-baselines'), { recursive: true });
            fs.writeFileSync(path.join(dir, 'tests/ui-baselines/home.png'), png);
            fs.writeFileSync(path.join(dir, 'notes.txt'), png);
            fs.writeFileSync(path.join(dir, 'game'), Buffer.from([0x80, 0x37, 0x12, 0x40, 0]));
            fs.writeFileSync(path.join(dir, 'readme.png'), 'not really a picture');
            fs.writeFileSync(path.join(dir, 'ignored.bin'), png);
            fs.writeFileSync(path.join(dir, '.gitignore'), 'ignored.bin\n');
            fs.writeFileSync(path.join(dir, 'tracked.dat'), Buffer.from('PK\u0003\u0004'));
            execFileSync('git', ['add', 'tracked.dat'], { cwd: dir, env: outsideGit });
            const paths = repoPaths(dir, outsideGit);
            expect(paths).toContain('notes.txt');
            expect(findBinaries(dir, paths).sort((a, b) => a.path.localeCompare(b.path))).toEqual([
                { path: 'game', kind: 'n64-rom' },
                { path: 'notes.txt', kind: 'png' },
                { path: 'tracked.dat', kind: 'zip' },
            ]);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it('TEMPLATE-16: a tracked path deleted from the working tree is skipped, not an error', () => {
        expect(findBinaries(ROOT, ['no/such/file.png'])).toEqual([]);
    });

    it('TEMPLATE-16: every allowlist entry still matches a file the repo has, in the core', () => {
        /* a plugin repo has none of the core's pictures, so this holds only where the core's are */
        if (!fs.existsSync(path.join(ROOT, 'packages/web'))) return;
        const paths = repoPaths(ROOT);
        for (const allowed of ALLOWED) expect(paths.some(p => allowed.test(p))).toBe(true);
    });

    it('TEMPLATE-16: no unlisted image, audio, archive, ROM or PDF is tracked or about to be', () => {
        expect(findBinaries(ROOT, repoPaths(ROOT))).toEqual([]);
    });
});
