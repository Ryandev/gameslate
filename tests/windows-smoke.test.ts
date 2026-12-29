import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { smokeTest } from '../tools/windows-smoke.mjs';

/*
 * The Windows CI job's smoke test of the tester's zip (docs/specs/windows.md, WINDOWS-24), run
 * here on a stand-in GameSlate: this machine's node running the bundle, in place of the zip's
 * GameSlate.exe.
 */

/* an unpacked folder whose app\gameslate.mjs is `script`, laid out as the zip is (UPDATES-16) */
function unpacked(script: string): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-smoke-'));
    fs.mkdirSync(path.join(dir, 'app'));
    fs.writeFileSync(path.join(dir, 'app', 'gameslate.mjs'), script);
    return dir;
}

const standIn = (dir: string): [string, string] => [
    process.execPath,
    path.join(dir, 'app', 'gameslate.mjs'),
];

const serving = (status: number, body: string) => `
import http from 'node:http';
import fs from 'node:fs';
const home = process.env.HOME;
http.createServer((req, res) => {
    /* what the daemon would see as its home folder: the smoke test's own, not the account's */
    fs.writeFileSync(${JSON.stringify('HOME_FILE')}, home);
    res.writeHead(${status}, { 'content-type': 'text/html' });
    res.end(${JSON.stringify(body)});
}).listen(Number(process.env.GAMESLATE_PORT), '127.0.0.1');
`;

describe('smokeTest', () => {
    it('WINDOWS-24: passes when GameSlate answers GET / with a page, in a home folder of its own, and stops it', async () => {
        const dir = unpacked(
            serving(200, '<!doctype html><html></html>').replace(
                '"HOME_FILE"',
                JSON.stringify(path.join(os.tmpdir(), `gs-smoke-home-seen-${process.pid}`)),
            ),
        );
        const seen = path.join(os.tmpdir(), `gs-smoke-home-seen-${process.pid}`);
        const { port } = await smokeTest(dir, { start: standIn(dir) });
        const home = fs.readFileSync(seen, 'utf8');
        expect(home).toMatch(/gs-smoke-home-/);
        expect(home).not.toBe(os.homedir());
        /* removed after, and the daemon stopped */
        expect(fs.existsSync(home)).toBe(false);
        await expect(fetch(`http://127.0.0.1:${port}/`)).rejects.toThrow();
        fs.rmSync(seen);
    }, 60_000);

    it('WINDOWS-24: fails on another status, or a 200 with no page', async () => {
        const failing = unpacked(serving(500, 'no').replace('"HOME_FILE"', '"/dev/null"'));
        await expect(smokeTest(failing, { start: standIn(failing) })).rejects.toThrow(
            /GET \/ answered 500/,
        );
        const empty = unpacked(serving(200, '{}').replace('"HOME_FILE"', '"/dev/null"'));
        await expect(smokeTest(empty, { start: standIn(empty) })).rejects.toThrow(
            /200 with no page/,
        );
    }, 60_000);

    it('WINDOWS-24: fails when GameSlate exits, with its output', async () => {
        const dir = unpacked("console.error('cannot load plugins'); process.exit(3);");
        await expect(smokeTest(dir, { start: standIn(dir) })).rejects.toThrow(
            /GameSlate exited \(3\)[\s\S]*cannot load plugins/,
        );
    }, 60_000);
});

describe('smokeTest, the zip holds a choice of every plugin', () => {
    it('PLUGINS-93: replaces the unpacked copy\'s "all" with a choice of none before GameSlate starts, so a CI run fetches no plugin', async () => {
        const seen = path.join(os.tmpdir(), `gs-smoke-choice-seen-${process.pid}`);
        const dir = unpacked(`
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const choice = fs.readFileSync(path.join(process.env.GAMESLATE_APP_DIR, 'plugins-wanted.json'), 'utf8');
http.createServer((req, res) => {
    fs.writeFileSync(${JSON.stringify(seen)}, choice);
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<!doctype html><html></html>');
}).listen(Number(process.env.GAMESLATE_PORT), '127.0.0.1');
`);
        fs.writeFileSync(
            path.join(dir, 'plugins-wanted.json'),
            JSON.stringify({ installId: 'zip', ids: ['demo'], fromZip: true }),
        );
        await smokeTest(dir, { start: standIn(dir) });
        const said = JSON.parse(fs.readFileSync(seen, 'utf8'));
        fs.rmSync(seen);
        expect(said).toEqual({ installId: 'smoke-test', ids: [] });
    }, 60_000);
});

describe('smokeTest, a GameSlate that never listens', () => {
    it('WINDOWS-24: fails once its budget is spent, and stops it', async () => {
        const dir = unpacked('setInterval(() => {}, 1000);');
        await expect(smokeTest(dir, { start: standIn(dir), budgetMs: 1_000 })).rejects.toThrow(
            /didn't answer on \d+ in 1 s/,
        );
    }, 60_000);
});

describe('the Windows CI job', () => {
    it('WINDOWS-24: runs the Windows folder and setup tests live, builds the zip and smoke-tests it unpacked', () => {
        const ci = fs.readFileSync(
            path.resolve(import.meta.dirname, '..', '.github/workflows/ci.yml'),
            'utf8',
        );
        const job = ci.slice(ci.indexOf('\n  windows:\n'));
        expect(job).toMatch(
            /os: \[windows-latest, windows-2022\]\n {4}runs-on: \$\{\{ matrix\.os \}\}/,
        );
        expect(job).toMatch(/GAMESLATE_WINDOWS_LIVE: '1'/);
        for (const test of [
            'packages/daemon/src/game-folders/windows-rule.test.ts',
            /* FILES-18: Windows' own PowerShell asked where the player's own files are */
            'packages/daemon/src/game-folders/windows-known-folders.test.ts',
            'packages/daemon/src/game-folders/steam-installs.test.ts',
            'tests/windows-setup.test.ts',
            /* the network switch's live test, and the two koffi ones (every run step of the job) */
            'packages/daemon/src/network/network-access.test.ts',
            /* ASSETS-69: an open file can't be replaced on Windows alone */
            'packages/daemon/src/http/send-file-in-use.test.ts',
            'packages/sources/src/os/windows/windows-kernel32.test.ts',
            'packages/daemon/src/tray/user32.test.ts',
        ])
            expect(job).toContain(test);
        /* vitest skips a path that matches no file while another one does, so the job would shrink
         * without failing: every test file the job names must exist */
        const named = [...job.matchAll(/(?:packages|tests)\/[\w./-]+\.test\.tsx?/g)].map(m => m[0]);
        expect(named.length).toBeGreaterThanOrEqual(8);
        for (const file of named) {
            expect(
                fs.existsSync(path.resolve(import.meta.dirname, '..', file)),
                `${file} is named in ci.yml's Windows job but is not there`,
            ).toBe(true);
        }
        /* the Linux rule's own suite (POSIX links, a ChimeraOS home) isn't Windows' */
        expect(job).not.toMatch(/vitest run[^\n]*game-folders\.test\.ts/);
        const order = [
            'yarn build',
            'yarn package:windows',
            'Expand-Archive',
            'node tools/windows-smoke.mjs',
        ].map(s => job.indexOf(s));
        expect(order.every(i => i > 0)).toBe(true);
        expect([...order].sort((a, b) => a - b)).toEqual(order);
    });
});
