import { spawn, execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import jsQR from 'jsqr';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
    classify,
    SIGNED_KINDS,
    TAG_COPIES,
    verifyRelease,
} from '../deploy/linux/verify-release.mjs';
import { printAddressBundle } from '../tools/build-print-address.mjs';
import { RELEASE_FILES } from '../tools/package-release.mjs';
import { publicKeyText, signFile, statementText, verifyFile } from '../tools/update-signing.mjs';

/*
 * The one-step Linux install (docs/specs/linux-install.md): the real stub, verifier and installer
 * run in a temporary home folder against a fake release served from a local HTTP server on port
 * 0. `uname`, `systemctl`, `sysctl` and `sudo` on PATH are fakes that record their calls; the
 * keys are the test's own. No network, and nothing outside the temporary folder is touched.
 */

const REPO = path.resolve(import.meta.dirname, '..');
const LINUX = path.join(REPO, 'deploy/linux');
const STUB = fs.readFileSync(path.join(LINUX, 'install.sh'), 'utf8');
const VERSION = '1.2.3';
const NODE_VERSION = 'v24.24.0';
const NODE_FILE = `node-${NODE_VERSION}-linux-x64.tar.gz`;
const NOW = Date.parse('2026-12-23T12:00:00Z');
const ESC = String.fromCharCode(27);
const ADDRESS = 'http://192.168.1.250:4310/';
const sha256 = (bytes: Buffer | string): string =>
    crypto.createHash('sha256').update(bytes).digest('hex');
const read = (...parts: string[]): Buffer => fs.readFileSync(path.join(...parts));
const write = (file: string, text: string | Buffer, mode?: number): void => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text, mode === undefined ? {} : { mode });
};

const newKey = () => crypto.generateKeyPairSync('ed25519').privateKey;
let rootKey: crypto.KeyObject;
let releaseKey: crypto.KeyObject;
let otherKey: crypto.KeyObject;
beforeAll(() => {
    rootKey = newKey();
    releaseKey = newKey();
    otherKey = newKey();
});

let tmp = '';
beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-linux-install-'));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

/* ---- a fake release ---------------------------------------------------------------------- */

interface Tamper {
    /** the daemon's own script, signed as it is (what `gameslate status` prints) */
    daemon?: string;
    /** changes the unpacked tree after the manifest was made from it */
    tree?: (folder: string) => void;
    statementSignedBy?: crypto.KeyObject;
    manifestSignedBy?: crypto.KeyObject;
    releaseKeyInStatement?: crypto.KeyObject | null;
    notAfter?: string;
    manifestVersion?: string;
    tarballSha?: string;
    nodePinSha?: string;
}

interface Built {
    version: string;
    /** the release's downloads, by file name */
    downloads: Map<string, Buffer>;
    /** the tag's files, by path in the repo */
    tagFiles: Map<string, Buffer>;
    nodeTarball: Buffer;
    nodeSha: string;
    /** the unpacked tarball, as install.sh unpacks it, and the folders verify-release reads */
    dirs: { releaseDir: string; stage: string; rawDir: string };
    rootText: string;
}

let nodeTarball: Buffer | undefined;
beforeEach(() => {
    nodeTarball = undefined;
});

function fakeNodeTarball(base: string): Buffer {
    const nodeDir = path.join(base, `node-${NODE_VERSION}-linux-x64`);
    write(
        path.join(nodeDir, 'bin/node'),
        `#!/bin/sh\nif [ "$1" = --version ]; then echo ${NODE_VERSION}; exit 0; fi\nexec "${process.execPath}" "$@"\n`,
        0o755,
    );
    execFileSync('tar', ['-czf', path.join(base, NODE_FILE), '-C', base, path.basename(nodeDir)], {
        env: { ...process.env, COPYFILE_DISABLE: '1' },
    });
    return read(base, NODE_FILE);
}

function build(version: string, changes: Tamper = {}): Built {
    /* what a faithful release has, which a test's changes replace */
    const tamper: Tamper = {
        manifestVersion: version,
        notAfter: '2027-06-01',
        manifestSignedBy: releaseKey,
        statementSignedBy: rootKey,
        releaseKeyInStatement: releaseKey,
        ...changes,
    };
    const base = path.join(tmp, `release-${version}`);
    const stage = path.join(base, 'stage');
    const folder = path.join(stage, `gameslate-${version}`);
    write(path.join(folder, 'gameslate.mjs'), tamper.daemon ?? daemonScript(version));
    write(path.join(folder, 'quickjs.wasm'), `quickjs ${version}`);
    write(path.join(folder, 'webp_enc.wasm'), 'webp');
    write(path.join(folder, 'webp_enc.LICENSE'), 'webp licence');
    write(path.join(folder, 'THIRD_PARTY_LICENSES.txt'), 'licences');
    write(path.join(folder, 'web/index.html'), `<html>${version}</html>`);
    write(path.join(folder, 'web/assets/app.js'), 'app');
    write(path.join(folder, 'plugins/n64/manifest.json'), '{"id":"n64"}');
    for (const name of ['LICENSE', 'THIRD_PARTY_NOTICES.md', 'README.md'])
        write(path.join(folder, name), name);
    write(path.join(folder, 'bin/n64-gameslate'), '#!/bin/sh\n');
    fs.cpSync(path.join(REPO, 'deploy/gameslate'), path.join(folder, 'bin/gameslate'));
    fs.cpSync(path.join(REPO, 'deploy/gameslate.service'), path.join(folder, 'gameslate.service'));
    fs.cpSync(path.join(LINUX, 'install-release.sh'), path.join(folder, 'install-release.sh'));
    fs.cpSync(path.join(LINUX, 'print-address.mjs'), path.join(folder, 'print-address.mjs'));

    /* the manifest: the Windows zip's own list, so it also names files only Windows has */
    const files = [
        'gameslate.mjs',
        'quickjs.wasm',
        'webp_enc.wasm',
        'webp_enc.LICENSE',
        'THIRD_PARTY_LICENSES.txt',
        'web/index.html',
        'web/assets/app.js',
        'plugins/n64/manifest.json',
    ].map(rel => {
        const bytes = read(folder, rel);
        return { path: `app/${rel}`, size: bytes.length, sha256: sha256(bytes) };
    });
    files.push({ path: 'app/GameSlate.exe', size: 3, sha256: sha256('exe') });
    const manifest = Buffer.from(
        JSON.stringify({
            format: 1,
            product: 'gameslate-windows-tester',
            version: tamper.manifestVersion,
            files,
        }),
    );
    const releaseKeyText =
        tamper.releaseKeyInStatement === null ? null : publicKeyText(tamper.releaseKeyInStatement!);
    const statement = Buffer.from(statementText(1, releaseKeyText, tamper.notAfter!));
    tamper.tree?.(folder);

    const tarball = path.join(base, `gameslate-${version}.tar.gz`);
    execFileSync('tar', ['-czf', tarball, '-C', stage, `gameslate-${version}`], {
        env: { ...process.env, COPYFILE_DISABLE: '1' },
    });
    const tarballBytes = read(tarball);
    const downloads = new Map<string, Buffer>([
        [`gameslate-${version}.tar.gz`, tarballBytes],
        [
            `gameslate-${version}.tar.gz.sha256`,
            Buffer.from(
                `${tamper.tarballSha ?? sha256(tarballBytes)}  gameslate-${version}.tar.gz\n`,
            ),
        ],
        ['update-manifest.json', manifest],
        [
            'update-manifest.json.sig',
            Buffer.from(signFile('manifest', manifest, tamper.manifestSignedBy!)),
        ],
        ['release-key.json', statement],
        [
            'release-key.json.sig',
            Buffer.from(signFile('statement', statement, tamper.statementSignedBy!)),
        ],
    ]);

    /* Node: a script that says its version and runs this test's own Node. One tarball per test, so
     * every release built in it pins the same bytes (the fake nodejs.org serves one file). */
    nodeTarball ??= fakeNodeTarball(base);
    const rootText = `${JSON.stringify({ publicKey: publicKeyText(rootKey) })}\n`;
    const rawDir = path.join(base, 'raw');
    const tagFiles = new Map<string, Buffer>([
        ['deploy/linux/verify-release.mjs', read(LINUX, 'verify-release.mjs')],
        ['deploy/linux/install-release.sh', read(LINUX, 'install-release.sh')],
        ['deploy/linux/print-address.mjs', read(LINUX, 'print-address.mjs')],
        [
            'deploy/linux/node-pin',
            Buffer.from(
                `${NODE_VERSION} ${NODE_FILE} ${tamper.nodePinSha ?? sha256(nodeTarball)}\n`,
            ),
        ],
        ['deploy/update-keys/root.json', Buffer.from(rootText)],
        ['deploy/gameslate.service', read(REPO, 'deploy/gameslate.service')],
        ['deploy/gameslate', read(REPO, 'deploy/gameslate')],
    ]);
    for (const [repoPath, bytes] of tagFiles)
        write(path.join(rawDir, path.basename(repoPath)), bytes);
    const releaseDir = path.join(base, 'dl');
    for (const [name, bytes] of downloads) write(path.join(releaseDir, name), bytes);
    return {
        version,
        downloads,
        tagFiles,
        nodeTarball,
        nodeSha: sha256(nodeTarball),
        dirs: { releaseDir, stage, rawDir },
        rootText,
    };
}

/* what the packed daemon would print for `gameslate status` */
const daemonScript = (version: string): string =>
    [
        `// fake daemon ${version}`,
        'if (process.argv[2] === "status") {',
        '  console.log("GameSlate links:");',
        '  console.log("  Set up a phone or tablet: http://pc.local:4310/");',
        `  console.log("  If that doesn't open: ${ADDRESS}");`,
        '}',
        '',
    ].join('\n');

/* ---- a local GitHub, raw host and nodejs.org -------------------------------------------------- */

interface Server {
    base: string;
    requests: string[];
    publish: (built: Built, latest?: boolean) => void;
    close: () => Promise<void>;
}

async function serve(): Promise<Server> {
    const routes = new Map<string, Buffer>();
    const requests: string[] = [];
    let latest = '';
    const server = http.createServer((req, res) => {
        const url = req.url ?? '';
        requests.push(`${req.method} ${url}`);
        if (url === '/gh/releases/latest' && latest !== '') {
            res.writeHead(302, { Location: `/gh/releases/tag/v${latest}` }).end();
        } else if (url.startsWith('/gh/releases/tag/')) {
            res.writeHead(200).end();
        } else {
            const body = routes.get(url);
            if (body === undefined) res.writeHead(404).end();
            else res.writeHead(200, { 'Content-Length': body.length }).end(body);
        }
    });
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
    const { port } = server.address() as AddressInfo;
    return {
        base: `http://127.0.0.1:${port}`,
        requests,
        publish(built, isLatest = true) {
            for (const [name, bytes] of built.downloads)
                routes.set(`/gh/releases/download/v${built.version}/${name}`, bytes);
            for (const [repoPath, bytes] of built.tagFiles)
                routes.set(`/raw/v${built.version}/${repoPath}`, bytes);
            routes.set(`/node/${NODE_VERSION}/${NODE_FILE}`, built.nodeTarball);
            if (isLatest) latest = built.version;
        },
        close: () => new Promise(done => server.close(() => done())),
    };
}

/* ---- the PC: a PATH of real tools and fakes ------------------------------------------------------ */

const REAL_TOOLS = [
    'sh',
    'bash',
    'env',
    'id',
    'tr',
    'wc',
    'cut',
    'grep',
    'cat',
    'rm',
    'mkdir',
    'mktemp',
    'curl',
    'tar',
    'sha256sum',
    'shasum',
    'sleep',
    'touch',
    'cp',
    'mv',
    'rmdir',
    'chmod',
    'basename',
    'dirname',
];

function pcTools(without: string[]): string {
    const bin = path.join(tmp, 'pc-bin');
    fs.mkdirSync(bin, { recursive: true });
    for (const tool of REAL_TOOLS) {
        if (without.includes(tool)) continue;
        const found = (process.env.PATH ?? '')
            .split(path.delimiter)
            .map(dir => path.join(dir, tool))
            .find(file => fs.existsSync(file));
        if (found !== undefined && !fs.existsSync(path.join(bin, tool)))
            fs.symlinkSync(found, path.join(bin, tool));
    }
    const fake = (name: string, body: string) =>
        write(path.join(bin, name), `#!/bin/sh\n${body}\n`, 0o755);
    if (!without.includes('uname'))
        fake(
            'uname',
            'case "$1" in -m) echo "${FAKE_UNAME_M:-x86_64}";; *) echo "${FAKE_UNAME_S:-Linux}";; esac',
        );
    if (!without.includes('systemctl'))
        fake(
            'systemctl',
            [
                'echo "$*" >> "$FAKE_STATE/calls"',
                'case "$*" in',
                '  *is-active*) [ -f "$FAKE_STATE/active" ]; exit $? ;;',
                '  *restart*|*start*) touch "$FAKE_STATE/active" ;;',
                '  *stop*) rm -f "$FAKE_STATE/active" ;;',
                'esac',
            ].join('\n'),
        );
    /* a system setting is never changed: these only record that they were called */
    for (const name of ['sysctl', 'sudo', 'su', 'pkexec'])
        fake(name, 'echo "$0 $*" >> "$FAKE_STATE/forbidden"');
    return bin;
}

interface Run {
    code: number | null;
    out: string;
    err: string;
}

interface Pc {
    home: string;
    state: string;
    tmpdir: string;
    calls: () => string[];
    run: (
        extra?: Record<string, string | undefined>,
        without?: string[],
        script?: string,
    ) => Promise<Run>;
}

function newPc(server: Server): Pc {
    const home = path.join(tmp, 'home');
    const state = path.join(tmp, 'state');
    const tmpdir = path.join(tmp, 'tmpdir');
    for (const dir of [home, state, tmpdir]) fs.mkdirSync(dir, { recursive: true });
    return {
        home,
        state,
        tmpdir,
        calls: () =>
            fs.existsSync(path.join(state, 'calls'))
                ? fs.readFileSync(path.join(state, 'calls'), 'utf8').trim().split('\n')
                : [],
        run(extra = {}, without = [], script = STUB) {
            const env: Record<string, string> = {
                PATH: pcTools(without),
                HOME: home,
                TMPDIR: tmpdir,
                FAKE_STATE: state,
                GAMESLATE_GITHUB_BASE: `${server.base}/gh`,
                GAMESLATE_RAW_BASE: `${server.base}/raw`,
                GAMESLATE_NODE_BASE: `${server.base}/node`,
                GAMESLATE_WAIT_SECONDS: '5',
                GAMESLATE_YAMA_FILE: path.join(state, 'no-yama'),
            };
            for (const [key, value] of Object.entries(extra)) {
                if (value === undefined) delete env[key];
                else env[key] = value;
            }
            return new Promise<Run>((resolve, reject) => {
                /* the script goes in on stdin, as `curl … | sh` gives it */
                const child = spawn('/bin/sh', [], { env, stdio: ['pipe', 'pipe', 'pipe'] });
                let out = '';
                let err = '';
                child.stdout.on('data', (d: Buffer) => (out += d.toString()));
                child.stderr.on('data', (d: Buffer) => (err += d.toString()));
                child.on('error', reject);
                child.on('close', code => resolve({ code, out, err }));
                child.stdin.end(script);
            });
        },
    };
}

/** What the home folder holds, as relative paths, files and folders. */
function listing(dir: string): string[] {
    const found: string[] = [];
    const walk = (current: string): void => {
        for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
            const full = path.join(current, entry.name);
            found.push(path.relative(dir, full));
            if (entry.isDirectory()) walk(full);
        }
    };
    walk(dir);
    return found.sort();
}

/* the QR printed on `out`, decoded by the same library the phone-side reader uses */
function decodeQr(out: string): string | null {
    const cell = new RegExp(`${ESC}\\[(30|37);(40|47)m\u2580`, 'g');
    const rows = out
        .split('\n')
        .map(line => [...line.matchAll(cell)].map(m => [m[1] === '30', m[2] === '40'] as const))
        .filter(row => row.length > 0);
    if (rows.length === 0) return null;
    const width = rows[0]?.length ?? 0;
    const scale = 6;
    const height = rows.length * 2;
    const pixels = new Uint8ClampedArray(width * scale * height * scale * 4);
    for (let y = 0; y < height * scale; y++) {
        for (let x = 0; x < width * scale; x++) {
            const cellPair = rows[Math.floor(y / scale / 2)]?.[Math.floor(x / scale)];
            const dark = (Math.floor(y / scale) % 2 === 0 ? cellPair?.[0] : cellPair?.[1]) === true;
            pixels.fill(
                dark ? 0 : 255,
                (y * width * scale + x) * 4,
                (y * width * scale + x) * 4 + 3,
            );
            pixels[(y * width * scale + x) * 4 + 3] = 255;
        }
    }
    return jsQR(pixels, width * scale, height * scale)?.data ?? null;
}

let server: Server;
beforeEach(async () => {
    server = await serve();
});
afterEach(async () => {
    await server.close();
});

describe('the stub and the installer, end to end', () => {
    it('LINUXINSTALL-01, 08, 09, 10, 11, 12: installs the latest release under the home folder and shows the address and QR', async () => {
        server.publish(build('1.2.2', {}), false);
        const latest = build(VERSION);
        server.publish(latest);
        const pc = newPc(server);
        const run = await pc.run();
        expect(run.err).not.toMatch(/^GameSlate install:/m);
        expect(run.code).toBe(0);
        expect(run.out).toContain(`Installing GameSlate ${VERSION}`);
        /* LINUXINSTALL-09: the app, the command and the unit are under the home folder, and no more */
        const data = path.join(pc.home, '.local/share/gameslate');
        expect(read(data, 'gameslate.mjs').toString()).toContain(`fake daemon ${VERSION}`);
        expect(read(data, 'web/index.html').toString()).toContain(VERSION);
        expect(fs.existsSync(path.join(data, 'plugins/n64/manifest.json'))).toBe(true);
        expect(fs.readFileSync(path.join(data, '.gameslate-version'), 'utf8').trim()).toBe(VERSION);
        for (const folder of ['installed', 'local-assets', 'downloads'])
            expect(fs.statSync(path.join(data, folder)).isDirectory()).toBe(true);
        /* LINUXINSTALL-10: its own Node, with the sha256 it was checked against */
        expect(fs.readFileSync(path.join(data, 'node/.gameslate-node-sha256'), 'utf8').trim()).toBe(
            latest.nodeSha,
        );
        expect(fs.statSync(path.join(pc.home, '.local/bin/gameslate')).mode & 0o111).not.toBe(0);
        expect(
            read(pc.home, '.config/systemd/user/gameslate.service').equals(
                read(REPO, 'deploy/gameslate.service'),
            ),
        ).toBe(true);
        /* the unit is enabled and started, as the player, with systemctl --user only */
        const calls = pc.calls();
        expect(calls).toContain('--user daemon-reload');
        expect(calls).toContain('--user enable gameslate.service');
        expect(calls).toContain('--user restart gameslate.service');
        /* LINUXINSTALL-15: the only system program called was systemctl --user */
        expect(calls.every(c => c.startsWith('--user '))).toBe(true);
        expect(fs.existsSync(path.join(pc.state, 'forbidden'))).toBe(false);
        /* only these two folders of the home folder were written, and the temporary one is gone */
        expect(fs.readdirSync(pc.home).sort()).toEqual(['.config', '.local']);
        expect(fs.readdirSync(pc.tmpdir)).toEqual([]);
        /* the daemon's own links, and a QR that decodes to the IP address link */
        expect(run.out).toContain("If that doesn't open: " + ADDRESS);
        expect(decodeQr(run.out)).toBe(ADDRESS);
        expect(run.out).toContain(`GameSlate ${VERSION} is installed and running.`);
    });

    it('LINUXINSTALL-01: GAMESLATE_VERSION installs that release, with or without the v', async () => {
        server.publish(build('1.2.2', {}), false);
        server.publish(build(VERSION));
        for (const spelled of ['1.2.2', 'v1.2.2']) {
            const pc = newPc(server);
            const run = await pc.run({ GAMESLATE_VERSION: spelled });
            expect(run.code, run.err).toBe(0);
            expect(read(pc.home, '.local/share/gameslate/gameslate.mjs').toString()).toContain(
                'fake daemon 1.2.2',
            );
            fs.rmSync(pc.home, { recursive: true, force: true });
        }
        const pc = newPc(server);
        for (const bad of ['1.2', '1.2.3.4', '../1.2.3', '1.2.x', 'latest', '1..3'])
            expect((await pc.run({ GAMESLATE_VERSION: bad })).code, bad).toBe(1);
        expect(fs.readdirSync(pc.home)).toEqual([]);
    });

    it("LINUXINSTALL-13: a second run changes nothing and says so; a new release replaces the app and keeps the player's folders", async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        const data = path.join(pc.home, '.local/share/gameslate');
        write(path.join(data, 'installed/mine/manifest.json'), 'a plugin the player added');
        write(path.join(data, 'local-assets/map.png'), 'a built map');
        write(path.join(data, 'downloads/file.bin'), 'a download');
        const before = listing(pc.home);
        const callsBefore = pc.calls().length;

        const again = await pc.run();
        expect(again.code).toBe(0);
        expect(again.out).toContain(
            `Nothing to change: GameSlate ${VERSION} was already installed and is running.`,
        );
        expect(again.out).not.toMatch(/^\s+(installed|wrote|put|started|stopped|made)/m);
        expect(again.out).toContain('already as it should be');
        expect(listing(pc.home)).toEqual(before);
        const later = pc.calls().slice(callsBefore);
        expect(later.some(c => /restart|stop|start/.test(c))).toBe(false);

        server.publish(build('1.3.0'));
        const update = await pc.run();
        expect(update.code).toBe(0);
        expect(update.out).toContain('stopped GameSlate to replace it');
        expect(update.out).toContain('installed GameSlate 1.3.0');
        expect(read(data, 'gameslate.mjs').toString()).toContain('fake daemon 1.3.0');
        expect(read(data, 'installed/mine/manifest.json').toString()).toBe(
            'a plugin the player added',
        );
        expect(read(data, 'local-assets/map.png').toString()).toBe('a built map');
        expect(read(data, 'downloads/file.bin').toString()).toBe('a download');
        expect(pc.calls().slice(callsBefore)).toContain('--user restart gameslate.service');
    });

    it('LINUXINSTALL-11: a service that has stopped is started again, though nothing changed', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        await pc.run();
        fs.rmSync(path.join(pc.state, 'active'));
        const before = pc.calls().length;
        const again = await pc.run();
        expect(again.code).toBe(0);
        expect(pc.calls().slice(before)).toContain('--user restart gameslate.service');
    });

    it('LINUXINSTALL-11: fails, saying where the log is, when GameSlate never answers', async () => {
        server.publish(build(VERSION, { daemon: 'process.exit(1)\n' }));
        const pc = newPc(server);
        const run = await pc.run({ GAMESLATE_WAIT_SECONDS: '1' });
        expect(run.code).toBe(1);
        expect(run.err).toContain("didn't answer within 1 seconds");
        expect(run.err).toContain('journalctl --user -u gameslate');
    });

    it('LINUXINSTALL-12: with no home-network address it says so and draws no QR', async () => {
        server.publish(build(VERSION, { daemon: 'console.log("GameSlate links:");\n' }));
        const pc = newPc(server);
        const run = await pc.run();
        expect(run.code).toBe(0);
        expect(run.out).toContain('found no home-network address');
        expect(run.out).not.toContain('\u2580');
    });

    it('LINUXINSTALL-14, 15: says what a ptrace_scope of 1 means, and never changes a setting', async () => {
        server.publish(build(VERSION));
        const quiet = newPc(server);
        write(path.join(quiet.state, 'ptrace_scope'), '0\n');
        const none = await quiet.run({
            GAMESLATE_YAMA_FILE: path.join(quiet.state, 'ptrace_scope'),
        });
        expect(none.out).not.toContain('ptrace_scope');

        fs.rmSync(quiet.home, { recursive: true, force: true });
        fs.mkdirSync(quiet.home);
        const yama = path.join(quiet.state, 'ptrace_scope');
        write(yama, '1\n');
        const run = await quiet.run({ GAMESLATE_YAMA_FILE: yama });
        expect(run.code).toBe(0);
        expect(run.out).toContain('kernel.yama.ptrace_scope is 1');
        expect(run.out).toContain('gameslate run -- ');
        expect(run.out).toContain('leaves that setting alone');
        expect(read(yama).toString()).toBe('1\n');
        /* neither sysctl nor sudo (nor su, pkexec) was ever called, in either run */
        expect(fs.existsSync(path.join(quiet.state, 'forbidden'))).toBe(false);
    });
});

describe('what the stub refuses', () => {
    it('LINUXINSTALL-02: a system that is not Linux, before any download', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        const run = await pc.run({ FAKE_UNAME_S: 'Darwin' });
        expect(run.code).toBe(1);
        expect(run.err).toContain('this installer is for Linux');
        expect(run.err).toContain('macOS isn');
        expect(run.err).toContain('Nothing was installed.');
        expect(server.requests).toEqual([]);
        expect(fs.readdirSync(pc.home)).toEqual([]);
    });

    it('LINUXINSTALL-02: a computer that is not x86_64', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        const run = await pc.run({ FAKE_UNAME_M: 'aarch64' });
        expect(run.code).toBe(1);
        expect(run.err).toContain('x86_64');
        expect(server.requests).toEqual([]);
    });

    it('LINUXINSTALL-02: no HOME, or HOME that is not a folder', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        for (const home of [undefined, '', 'relative', path.join(tmp, 'nope')]) {
            const run = await pc.run({ HOME: home });
            expect(run.code, String(home)).toBe(1);
            expect(run.err).toMatch(/HOME isn't set to a folder|doesn't exist/);
            expect(run.err).toContain('Nothing was installed.');
        }
        expect(server.requests).toEqual([]);
    });

    it.each(['curl', 'tar', 'systemctl', 'mktemp'])(
        'LINUXINSTALL-02: %s missing is named, before any download',
        async tool => {
            server.publish(build(VERSION));
            const pc = newPc(server);
            const run = await pc.run({}, [tool]);
            expect(run.code).toBe(1);
            expect(run.err).toMatch(new RegExp(`these programs are missing:.*\\b${tool}\\b`));
            expect(server.requests).toEqual([]);
            expect(fs.readdirSync(pc.home)).toEqual([]);
        },
    );

    it('LINUXINSTALL-02: names every missing tool, and a missing sha256 tool', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        const run = await pc.run({}, ['curl', 'tar', 'sha256sum', 'shasum']);
        expect(run.err).toContain('curl tar sha256sum');
    });

    it('LINUXINSTALL-03: a Node that is not the pinned one stops the install before it is unpacked or run', async () => {
        server.publish(build(VERSION, { nodePinSha: sha256('another Node') }));
        const pc = newPc(server);
        const run = await pc.run();
        expect(run.code).toBe(1);
        expect(run.err).toContain("doesn't match the sha256 the release pins");
        expect(server.requests.some(r => r.includes('/releases/download/'))).toBe(false);
        expect(fs.readdirSync(pc.home)).toEqual([]);
        expect(fs.readdirSync(pc.tmpdir)).toEqual([]);
    });

    it('LINUXINSTALL-04: a tarball that does not match its sha256 is refused before it is opened', async () => {
        const built = build(VERSION, { tarballSha: sha256('something else') });
        /* not even an archive: only a check that runs first can say it is the sha256 that is wrong */
        built.downloads.set(`gameslate-${VERSION}.tar.gz`, Buffer.from('not a tarball'));
        built.downloads.set(
            `gameslate-${VERSION}.tar.gz.sha256`,
            Buffer.from(`${sha256('something else')}  gameslate-${VERSION}.tar.gz\n`),
        );
        server.publish(built);
        const pc = newPc(server);
        const run = await pc.run();
        expect(run.code).toBe(1);
        expect(run.err).toContain(`gameslate-${VERSION}.tar.gz doesn't match its sha256`);
        expect(run.err).not.toContain('readable archive');
        expect(fs.readdirSync(pc.home)).toEqual([]);
        expect(fs.readdirSync(pc.tmpdir)).toEqual([]);
    });

    it('LINUXINSTALL-05: a tarball holding a link or an escaping name is refused before it is unpacked', async () => {
        for (const kind of ['symlink', 'dotdot']) {
            const built = build(VERSION);
            const base = path.join(tmp, `evil-${kind}`);
            fs.mkdirSync(path.join(base, `gameslate-${VERSION}`), { recursive: true });
            write(path.join(base, `gameslate-${VERSION}/gameslate.mjs`), 'x');
            if (kind === 'symlink')
                fs.symlinkSync('/etc', path.join(base, `gameslate-${VERSION}/web`));
            const archive = path.join(base, 'evil.tar.gz');
            const args =
                kind === 'symlink'
                    ? ['-czf', archive, '-C', base, `gameslate-${VERSION}`]
                    : [
                          '-czf',
                          archive,
                          '-C',
                          path.join(base, `gameslate-${VERSION}`),
                          '-s',
                          ',^,../,',
                          'gameslate.mjs',
                      ];
            execFileSync('tar', args, { env: { ...process.env, COPYFILE_DISABLE: '1' } });
            const bytes = read(archive);
            built.downloads.set(`gameslate-${VERSION}.tar.gz`, bytes);
            built.downloads.set(
                `gameslate-${VERSION}.tar.gz.sha256`,
                Buffer.from(`${sha256(bytes)}  gameslate-${VERSION}.tar.gz\n`),
            );
            server.publish(built);
            const pc = newPc(server);
            const run = await pc.run();
            expect(run.code, kind).toBe(1);
            expect(run.err, kind).toMatch(/holds a link|leaves its folder/);
            expect(fs.readdirSync(pc.home), kind).toEqual([]);
            fs.rmSync(pc.home, { recursive: true, force: true });
        }
    });

    it('LINUXINSTALL-06, 08: a manifest signed by another key refuses, and nothing is written under the home folder', async () => {
        server.publish(build(VERSION, { manifestSignedBy: otherKey }));
        const pc = newPc(server);
        const run = await pc.run();
        expect(run.code).toBe(1);
        expect(run.err).toContain("update-manifest.json isn't signed by the release key");
        expect(run.err).toContain('Nothing was installed.');
        expect(fs.readdirSync(pc.home)).toEqual([]);
        expect(pc.calls()).toEqual([]);
        expect(fs.readdirSync(pc.tmpdir)).toEqual([]);
    });

    it('LINUXINSTALL-07, 08: a changed file refuses end to end', async () => {
        server.publish(
            build(VERSION, {
                tree: folder => write(path.join(folder, 'web/index.html'), '<script>evil</script>'),
            }),
        );
        const pc = newPc(server);
        const run = await pc.run();
        expect(run.code).toBe(1);
        expect(run.err).toContain("web/index.html isn't what the signed manifest says");
        expect(fs.readdirSync(pc.home)).toEqual([]);
    });

    it('LINUXINSTALL-25: a stub cut short in the download runs nothing', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        const lines = STUB.split('\n');
        /* half way through, and with only the call to main missing */
        const half = await pc.run({}, [], lines.slice(0, Math.floor(lines.length / 2)).join('\n'));
        expect(half.code).not.toBe(0);
        await pc.run({}, [], lines.slice(0, -3).join('\n'));
        expect(server.requests).toEqual([]);
        expect(fs.readdirSync(pc.home)).toEqual([]);
        expect(pc.calls()).toEqual([]);
    });

    it('LINUXINSTALL-08: a check that prints nothing did not run, so the install does not go on', async () => {
        const built = build(VERSION);
        built.tagFiles.set('deploy/linux/verify-release.mjs', Buffer.from('process.exit(0);\n'));
        server.publish(built);
        const pc = newPc(server);
        const run = await pc.run();
        expect(run.code).toBe(1);
        expect(run.err).toContain("didn't say it passed");
        expect(fs.readdirSync(pc.home)).toEqual([]);
    });

    it('LINUXINSTALL-08: the installer inside the tarball runs after the check in the stub, never before', () => {
        const order = STUB.indexOf('verify-release.mjs" \\');
        expect(order).toBeGreaterThan(-1);
        expect(STUB.indexOf('install-release.sh" --node')).toBeGreaterThan(order);
        expect(STUB).not.toMatch(/openssl|gpg|ssh-keygen/);
    });
});

/* ---- the verifier, on its own ------------------------------------------------------------------ */

describe('verify-release.mjs', () => {
    const tag = `v${VERSION}`;
    const check = (built: Built, nowMs = NOW) =>
        verifyRelease({ ...built.dirs, rootText: built.rootText, tag, nowMs });

    it('LINUXINSTALL-06, 07: accepts a release made as the release tools make it', () => {
        const built = build(VERSION);
        expect(check(built).version).toBe(VERSION);
    });

    it.each([
        [
            'a manifest signed by another key',
            () => ({ manifestSignedBy: otherKey }),
            "isn't signed by the release key",
        ],
        [
            'a statement signed by another key',
            () => ({ statementSignedBy: otherKey }),
            "isn't signed by the root key",
        ],
        [
            'a statement naming another release key',
            () => ({ releaseKeyInStatement: otherKey }),
            "isn't signed by the release key",
        ],
        ['a revoked release key', () => ({ releaseKeyInStatement: null }), 'was revoked'],
        ['a statement that ended', () => ({ notAfter: '2026-12-22' }), 'ended on 2026-12-22'],
        [
            'a manifest for another version',
            () => ({ manifestVersion: '1.2.4' }),
            'is for 1.2.4, not 1.2.3',
        ],
    ] as Array<[string, () => Tamper, string]>)(
        'LINUXINSTALL-06: refuses %s',
        (_name, tamper, message) => {
            expect(() => check(build(VERSION, tamper()))).toThrow(message);
        },
    );

    it('LINUXINSTALL-06: refuses a manifest whose bytes changed after signing, and a root key of null', () => {
        const built = build(VERSION);
        write(
            path.join(built.dirs.releaseDir, 'update-manifest.json'),
            Buffer.concat([built.downloads.get('update-manifest.json')!, Buffer.from(' ')]),
        );
        expect(() => check(built)).toThrow('the signature does not verify');
        const fresh = build('1.2.4');
        expect(() =>
            verifyRelease({
                ...fresh.dirs,
                rootText: '{ "publicKey": null }',
                tag: 'v1.2.4',
                nowMs: NOW,
            }),
        ).toThrow('no root key');
    });

    it('LINUXINSTALL-06: refuses a signature of the other kind, as the updater does (UPDATES-02)', () => {
        const built = build(VERSION, {});
        const statement = built.downloads.get('release-key.json')!;
        /* the manifest's signature over the statement's bytes must not verify as a statement */
        const asManifest = signFile('manifest', statement, rootKey);
        write(path.join(built.dirs.releaseDir, 'release-key.json.sig'), asManifest);
        expect(() => check(built)).toThrow("isn't signed by the root key");
    });

    it.each([
        [
            'a signed file changed',
            (f: string) => write(path.join(f, 'gameslate.mjs'), 'evil'),
            "gameslate.mjs isn't what the signed manifest says",
        ],
        [
            'a file added under web/',
            (f: string) => write(path.join(f, 'web/extra.js'), 'x'),
            "web/extra.js isn't in the signed manifest",
        ],
        [
            'a plugin file added',
            (f: string) => write(path.join(f, 'plugins/n64/live.js'), 'x'),
            "isn't in the signed manifest",
        ],
        [
            'a signed file removed',
            (f: string) => fs.rmSync(path.join(f, 'web/assets/app.js')),
            'is missing web/assets/app.js',
        ],
        [
            'the installer changed',
            (f: string) => write(path.join(f, 'install-release.sh'), 'rm -rf ~'),
            "install-release.sh isn't the copy in the release's tag",
        ],
        [
            'the unit changed',
            (f: string) => write(path.join(f, 'gameslate.service'), '[Service]'),
            "gameslate.service isn't the copy",
        ],
        [
            'the command changed',
            (f: string) => write(path.join(f, 'bin/gameslate'), '#!/bin/sh\nevil'),
            "bin/gameslate isn't the copy",
        ],
        [
            'the QR printer changed',
            (f: string) => write(path.join(f, 'print-address.mjs'), 'evil'),
            "print-address.mjs isn't the copy",
        ],
        [
            'the installer removed',
            (f: string) => fs.rmSync(path.join(f, 'install-release.sh')),
            'is missing install-release.sh',
        ],
        [
            'an unknown file added',
            (f: string) => write(path.join(f, 'run-me.sh'), 'x'),
            "run-me.sh is a file this release shouldn't hold",
        ],
        [
            'a link added',
            (f: string) => fs.symlinkSync('/etc/passwd', path.join(f, 'web/link')),
            'is a link or a special file',
        ],
    ] as Array<[string, (folder: string) => void, string]>)(
        'LINUXINSTALL-07: refuses %s',
        (_name, change, message) => {
            expect(() => check(build(VERSION, { tree: change }))).toThrow(message);
        },
    );

    it('LINUXINSTALL-07: refuses a tarball with a folder of another name or more than one', () => {
        const built = build(VERSION);
        fs.mkdirSync(path.join(built.dirs.stage, 'extra'));
        expect(() => check(built)).toThrow('not just gameslate-1.2.3/');
    });

    it('LINUXINSTALL-07: files only Windows has, in the manifest, are ignored', () => {
        expect(() => check(build(VERSION))).not.toThrow();
    });

    it('LINUXINSTALL-16: knows every file the release list puts in the tarball', () => {
        for (const [, to] of RELEASE_FILES) {
            const rel = to === 'plugins' || to === 'web' ? `${to}/x` : to;
            expect(classify(rel), to).not.toBeNull();
        }
        expect(RELEASE_FILES.map(([, to]) => to)).toEqual(
            expect.arrayContaining(['install-release.sh', 'print-address.mjs']),
        );
        for (const rel of Object.keys(TAG_COPIES)) expect(classify(rel)).toBe('tag');
        expect(classify('anything-else.sh')).toBeNull();
    });

    it('LINUXINSTALL-19: agrees with the release tools about the signed format', () => {
        const bytes = Buffer.from('some bytes');
        const sig = signFile('manifest', bytes, releaseKey);
        expect(() => verifyFile('manifest', bytes, sig, publicKeyText(releaseKey))).not.toThrow();
        expect(SIGNED_KINDS).toEqual({
            statement: 'gameslate-release-key-v1',
            manifest: 'gameslate-update-manifest-v1',
        });
    });
});

describe('the files the install is made of', () => {
    it("LINUXINSTALL-17: the Linux Node pin is the Windows pin file's linux entry", () => {
        const pin = JSON.parse(
            fs.readFileSync(path.join(REPO, 'deploy/windows/node.json'), 'utf8'),
        ) as {
            version: string;
            linux: { file: string; sha256: string };
        };
        expect(fs.readFileSync(path.join(LINUX, 'node-pin'), 'utf8')).toBe(
            `${pin.version} ${pin.linux.file} ${pin.linux.sha256}\n`,
        );
    });

    it('LINUXINSTALL-18: print-address.mjs is what its builder makes', async () => {
        expect(fs.readFileSync(path.join(LINUX, 'print-address.mjs'), 'utf8')).toBe(
            await printAddressBundle(REPO),
        );
    });

    it('LINUXINSTALL-12: draws the QR for the "If that doesn\'t open" link only, and only an http IPv4 link', () => {
        const run = (text: string) =>
            execFileSync(process.execPath, [path.join(LINUX, 'print-address.mjs')], {
                input: text,
                encoding: 'utf8',
            });
        expect(decodeQr(run(`  If that doesn't open: ${ADDRESS}\n`))).toBe(ADDRESS);
        /* the .local link is the "set up" link: Android can't resolve it, so it is never the QR */
        expect(run('  Set up a phone or tablet: http://pc.local:4310/\n')).toContain(
            'no home-network address',
        );
        for (const hostile of [
            "If that doesn't open: http://evil.example/\u001b[2J",
            "If that doesn't open: https://192.168.1.250:4310/",
            "If that doesn't open: javascript:alert(1)",
        ])
            expect(run(hostile), hostile).toContain('no home-network address');
    });
});
