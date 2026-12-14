import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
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
    it('puts each built file where an install expects it', () => {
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
        expect(fs.existsSync(path.join(stage, 'plugins', 'index.txt'))).toBe(true);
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
                'THIRD_PARTY_LICENSES.txt',
                'THIRD_PARTY_NOTICES.md',
            ]),
        );
    });
});
