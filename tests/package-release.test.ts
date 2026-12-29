import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import { packReproducibleTarGz } from '../tools/reproducible-tar.mjs';
import { RELEASE_FILES, stageRelease } from '../tools/package-release.mjs';

function builtTree(skip: string[] = []): string {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-release-'));
    for (const [from] of RELEASE_FILES) {
        if (skip.includes(from)) continue;
        const file = path.extname(from) || from === 'LICENSE' || from.startsWith('deploy/');
        const target = file ? path.join(root, from) : path.join(root, from, 'index.txt');
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, from);
    }
    return root;
}

describe('package-release', () => {
    it('PLUGINS-69: puts each built file where an install expects it, and no plugin folder', () => {
        const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-stage-'));
        stageRelease(builtTree(), stage);
        expect(fs.readFileSync(path.join(stage, 'gameslate.mjs'), 'utf8')).toBe(
            'dist/gameslate.mjs',
        );
        expect(fs.readFileSync(path.join(stage, 'web', 'index.txt'), 'utf8')).toBe(
            'packages/web/dist',
        );
        expect(fs.readFileSync(path.join(stage, 'bin', 'n64-gameslate'), 'utf8')).toBe(
            'deploy/n64-gameslate',
        );
        for (const wrapper of ['ps1', 'ngc', 'dreamcast', 'ps3']) {
            expect(fs.readFileSync(path.join(stage, 'bin', `${wrapper}-gameslate`), 'utf8')).toBe(
                `deploy/${wrapper}-gameslate`,
            );
        }
        expect(fs.existsSync(path.join(stage, 'THIRD_PARTY_LICENSES.txt'))).toBe(true);
        /* PLUGINS-69: no plugin folder (the maintainer, 2026-12-25 and 2026-12-28, #547) */
        expect(fs.existsSync(path.join(stage, 'plugins'))).toBe(false);
        expect(RELEASE_FILES.map(([from]) => from)).not.toContain('dist/plugins');
    });

    it('refuses a tree that is not built, naming what is missing', () => {
        const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-stage-'));
        expect(() =>
            stageRelease(builtTree(['dist/THIRD_PARTY_LICENSES.txt', 'packages/web/dist']), stage),
        ).toThrow('not built: dist/THIRD_PARTY_LICENSES.txt, packages/web/dist');
    });

    it('ships the licences of what it bundles', () => {
        const shipped = RELEASE_FILES.map(([, to]) => to);
        expect(shipped).toEqual(
            expect.arrayContaining([
                'LICENSE',
                'PLUGIN-EXCEPTION.md',
                'THIRD_PARTY_LICENSES.txt',
                'THIRD_PARTY_NOTICES.md',
            ]),
        );
    });
});

/* a staged folder of the shapes a release has: nested folders, an executable, a long path */
function stagedFolder(name: string, mode: number, longName = 'x'.repeat(60)): string {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-repro-'));
    const folder = path.join(root, name);
    const files = [
        'gameslate.mjs',
        'bin/gameslate',
        `web/assets/${longName}/${longName}.js`,
        'a/b/c.txt',
    ];
    for (const rel of files) {
        const target = path.join(folder, rel);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, `content of ${rel}\n`.repeat(50));
        fs.chmodSync(target, rel === 'bin/gameslate' ? 0o700 | mode : 0o600 | mode);
    }
    return root;
}
const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');

describe('LINUXINSTALL-39: the release tarball is reproducible', () => {
    it('LINUXINSTALL-39: packing the same files twice, at other times, in other creation orders and under other umasks, gives the same bytes', () => {
        const old = process.umask();
        try {
            process.umask(0o022);
            const one = stagedFolder('gameslate-1.2.3', 0o044);
            const first = packReproducibleTarGz(one, 'gameslate-1.2.3');
            const later = new Date(Date.now() + 5000);
            for (const rel of ['gameslate.mjs', 'a/b/c.txt'])
                fs.utimesSync(path.join(one, 'gameslate-1.2.3', rel), later, later);
            /* the clock moves on: a time in the gzip header would show */
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1100);
            process.umask(0o077);
            const two = stagedFolder('gameslate-1.2.3', 0o044);
            fs.chmodSync(path.join(two, 'gameslate-1.2.3/a/b/c.txt'), 0o666);
            const second = packReproducibleTarGz(two, 'gameslate-1.2.3');
            expect(sha(second)).toBe(sha(first));
            expect(sha(packReproducibleTarGz(one, 'gameslate-1.2.3'))).toBe(sha(first));
        } finally {
            process.umask(old);
        }
    });

    it('LINUXINSTALL-39: a different file gives different bytes, and the archive is an ordinary tar.gz of fixed owner, time and modes', () => {
        const dir = stagedFolder('gameslate-1.2.3', 0);
        const bytes = packReproducibleTarGz(dir, 'gameslate-1.2.3');
        fs.appendFileSync(path.join(dir, 'gameslate-1.2.3/a/b/c.txt'), 'x');
        expect(sha(packReproducibleTarGz(dir, 'gameslate-1.2.3'))).not.toBe(sha(bytes));
        const out = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-repro-out-'));
        const file = path.join(out, 'a.tar.gz');
        fs.writeFileSync(file, bytes);
        const listing = execFileSync('tar', ['-tvzf', file], { encoding: 'utf8' });
        for (const line of listing.split('\n').filter(Boolean)) {
            expect(line, line).toMatch(
                /\b(root|0)\/(root|0)\b|\b0\/0\b|\broot\s+wheel\b|\b0\s+0\b/,
            );
            expect(line, line).toMatch(/1970|Jan\s+1\s+1970/);
        }
        const names = execFileSync('tar', ['-tzf', file], { encoding: 'utf8' })
            .split('\n')
            .filter(Boolean);
        expect(names).toEqual([...names].sort());
        execFileSync('tar', ['-xzf', file, '-C', out]);
        expect(fs.statSync(path.join(out, 'gameslate-1.2.3/bin/gameslate')).mode & 0o111).not.toBe(
            0,
        );
        expect(fs.statSync(path.join(out, 'gameslate-1.2.3/a/b/c.txt')).mode & 0o111).toBe(0);
        expect(fs.readFileSync(path.join(out, 'gameslate-1.2.3/gameslate.mjs'), 'utf8')).toContain(
            'content of',
        );
    });

    it('LINUXINSTALL-39: refuses a link or a path too long for a tar header, rather than packing it', () => {
        const dir = stagedFolder('gameslate-1.2.3', 0);
        fs.symlinkSync('/etc/passwd', path.join(dir, 'gameslate-1.2.3/web-link'));
        expect(() => packReproducibleTarGz(dir, 'gameslate-1.2.3')).toThrow(/link or special file/);
        const long = stagedFolder('gameslate-1.2.3', 0, 'y'.repeat(120));
        expect(() => packReproducibleTarGz(long, 'gameslate-1.2.3')).toThrow(/too long/);
    });
});
