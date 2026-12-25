import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RELEASE_FILES } from '../tools/package-release.mjs';
import { TESTER_FILES } from '../tools/package-windows-tester.mjs';

const root = path.resolve(import.meta.dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const PLAYER_BUNDLE_SOURCES = (): string[] => {
    const out: string[] = [];
    const walk = (dir: string) => {
        for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
            const rel = `${dir}/${entry.name}`;
            if (entry.isDirectory()) walk(rel);
            else if (/\.ts$/.test(entry.name) && !/\.test\.ts$/.test(entry.name)) out.push(rel);
        }
    };
    walk('packages/daemon/src');
    return out;
};

describe('gameslate drive stays out of player builds, and is on the gaming PC (#337)', () => {
    it('PRINCIPLES-14: the main bundle never imports the drive package', () => {
        /* static, dynamic and require forms alike; cli.ts reaches drive through the file only */
        const reach = /(?:from|import\s*\(|require\s*\()\s*['"]@gameslate\/drive/;
        const offenders = PLAYER_BUNDLE_SOURCES().filter(f => reach.test(read(f)));
        expect(offenders).toEqual([]);
        expect(PLAYER_BUNDLE_SOURCES()).toContain('packages/daemon/src/cli/drive-command.ts');
    });

    it('PRINCIPLES-14: the drive file is its own bundle, and the CLI loads it by file', () => {
        expect(read('scripts/bundle-daemon.mjs')).toContain(
            "bundle('packages/drive/src/index.ts', 'gameslate-drive.mjs')",
        );
        expect(read('packages/daemon/src/cli/drive-command.ts')).toContain(
            "DRIVE_BUNDLE = 'gameslate-drive.mjs'",
        );
    });

    /* skipped, and shown as skipped, where `yarn build` hasn't run; CI builds before it tests. The
     * bundler-config tests above and below hold the same line without a build. */
    it.skipIf(!fs.existsSync(path.join(root, 'dist/gameslate.mjs')))(
        'PRINCIPLES-14: the built main bundle holds no drive code',
        () => {
            const built = read('dist/gameslate.mjs');
            expect(built).not.toContain('gameslate drive freeze <pid>');
            expect(built).not.toContain('headless-emulator');
        },
    );

    it('PRINCIPLES-14: no release package, tester zip or installer lists the drive file', () => {
        const listed = JSON.stringify([RELEASE_FILES, TESTER_FILES]);
        expect(listed).not.toContain('gameslate-drive');
        for (const file of [
            'deploy/linux/install-release.sh',
            'deploy/linux/verify-release.mjs',
            'deploy/windows/GameSlate.cmd',
            'tools/check-windows-launcher.mjs',
        ]) {
            expect(read(file), file).not.toContain('gameslate-drive');
        }
    });

    it("PRINCIPLES-14: the dev deploy to the gaming PC ships the drive file gs-game's `drive` calls need", () => {
        expect(read('tools/deploy-chimeraos.mjs')).toContain("'dist/gameslate-drive.mjs'");
        expect(read('deploy/install-chimeraos.sh')).toContain(
            'scp "$ROOT_DIR/dist/gameslate-drive.mjs"',
        );
        expect(read('deploy/gs-game')).toMatch(/"\$GAMESLATE" drive /);
    });
});
