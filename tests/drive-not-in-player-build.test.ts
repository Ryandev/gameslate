import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RELEASE_FILES } from '../tools/package-release.mjs';
import { TESTER_FILES } from '../tools/package-windows-tester.mjs';

const root = path.resolve(import.meta.dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('gameslate drive stays out of player builds (#337)', () => {
    it('PRINCIPLES-14: the main bundle never imports the drive package', () => {
        const files = [
            'packages/daemon/src/cli/cli.ts',
            'packages/daemon/src/cli/drive-command.ts',
        ];
        for (const file of files) expect(read(file)).not.toContain("from '@gameslate/drive'");
    });

    it('PRINCIPLES-14: the drive file is its own bundle', () => {
        expect(read('scripts/bundle-daemon.mjs')).toContain(
            "bundle('packages/drive/src/index.ts', 'gameslate-drive.mjs')",
        );
    });

    it('PRINCIPLES-14: no release package, tester zip or deploy lists the drive file', () => {
        const listed = JSON.stringify([RELEASE_FILES, TESTER_FILES]);
        expect(listed).not.toContain('gameslate-drive');
        expect(read('tools/deploy-chimeraos.mjs')).not.toContain('gameslate-drive');
    });
});
