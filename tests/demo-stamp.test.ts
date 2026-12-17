import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { checkStaged, endDemo, unbuiltPins, writeDemoStamp } from '../tools/demo-stamp.mjs';

const TOOL = path.resolve(__dirname, '..', 'tools', 'demo-stamp.mjs');
const HOOK = path.resolve(__dirname, '..', '.githooks', 'pre-commit');

const lockText = (version: string) =>
    `${JSON.stringify({ plugins: [{ id: 'soh', repo: 'o/r', version, url: 'u', sha256: 's' }] })}\n`;

/* A throwaway repository with a pinned lock, its plugin built at `built` (or not built). */
function repo(pinned: string, built: string | null) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-demo-stamp-'));
    const git = (...args: string[]) =>
        execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir });
    git('init', '-q');
    fs.writeFileSync(path.join(dir, '.gitignore'), 'dist/\n.cache/\n');
    fs.writeFileSync(path.join(dir, 'plugins.lock.json'), lockText(pinned));
    git('add', '-A');
    git('commit', '-qm', 'first');
    const build = (version: string) => {
        fs.mkdirSync(path.join(dir, 'dist', 'plugins', 'soh'), { recursive: true });
        fs.writeFileSync(
            path.join(dir, 'dist', 'plugins', 'soh', 'manifest.json'),
            JSON.stringify({ id: 'soh', version }),
        );
    };
    if (built) build(built);
    const pin = (version: string) => {
        fs.writeFileSync(path.join(dir, 'plugins.lock.json'), lockText(version));
        git('add', 'plugins.lock.json');
    };
    return { dir, pin, build };
}

describe('the demo stamp: pins are committed only once yarn ui:demo passed on them', () => {
    it('refuses a staged pin the demo never passed on, and takes one it did', () => {
        const { dir, pin, build } = repo('0.8.6', '0.8.6');
        expect(writeDemoStamp(dir)).toBeNull();
        expect(checkStaged(dir)).toBeNull();
        pin('0.8.7');
        expect(checkStaged(dir)).toMatch(
            /plugins.lock.json is staged, but yarn ui:demo has not passed on these pins: run `yarn build && yarn ui:demo` first/,
        );
        build('0.8.7');
        expect(writeDemoStamp(dir)).toBeNull();
        expect(checkStaged(dir)).toBeNull();
    });

    it('records nothing for a demo that ran on plugins other than the pins', () => {
        const unbuilt = repo('0.8.7', '0.8.6');
        expect(unbuiltPins(unbuilt.dir)).toEqual(['soh 0.8.7 (built: 0.8.6)']);
        expect(writeDemoStamp(unbuilt.dir)).toBe(
            'the demo ran on plugins other than the pins: soh 0.8.7 (built: 0.8.6)',
        );
        const none = repo('0.8.7', null);
        expect(writeDemoStamp(none.dir)).toMatch(/soh 0\.8\.7 \(not built\)/);
        none.pin('0.8.8');
        expect(checkStaged(none.dir)).toMatch(/yarn ui:demo has not passed on this checkout/);
    });

    it('checks what is staged, not what is on disk', () => {
        const { dir, pin, build } = repo('0.8.6', '0.8.6');
        pin('0.8.7');
        /* the demo passes on 0.8.8 on disk while 0.8.7 is staged */
        fs.writeFileSync(path.join(dir, 'plugins.lock.json'), lockText('0.8.8'));
        build('0.8.8');
        expect(writeDemoStamp(dir)).toBeNull();
        expect(checkStaged(dir)).toMatch(/has not passed on these pins/);
    });

    it('records the pins of a passing run over every game, not over some', () => {
        const { dir } = repo('0.8.6', '0.8.6');
        const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
        const end = (onlyGames: string | undefined) =>
            endDemo({ root: dir, outDir: path.join(dir, '.harness'), failures: [], onlyGames });
        end('ship-of-harkinian');
        expect(log).toHaveBeenLastCalledWith(
            'Pins not recorded as demoed: GAMESLATE_DEMO_GAMES ran only ship-of-harkinian',
        );
        expect(fs.existsSync(path.join(dir, '.cache', 'demo-passed.json'))).toBe(false);
        end(undefined);
        expect(fs.existsSync(path.join(dir, '.cache', 'demo-passed.json'))).toBe(true);
        log.mockRestore();
    });

    it("is the pre-commit hook's: its command exits 1 on an undemoed pin", () => {
        const { dir, pin } = repo('0.8.6', '0.8.6');
        pin('0.8.7');
        const run = spawnSync(process.execPath, [TOOL, 'check-staged'], {
            cwd: dir,
            encoding: 'utf8',
        });
        expect(run.status).toBe(1);
        expect(run.stderr).toMatch(/^pre-commit: plugins.lock.json is staged/);
        expect(fs.readFileSync(HOOK, 'utf8')).toMatch(
            /\nnode tools\/demo-stamp\.mjs check-staged \|\| exit 1\n/,
        );
    });
});
