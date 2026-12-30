import { spawn, spawnSync, execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net, { type AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import jsQR from 'jsqr';
import { z } from 'zod';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
    classify,
    checkLinuxManifest,
    verifySigned,
    SIGNED_KINDS,
    TAG_COPIES,
    verifyRelease,
} from '../deploy/linux/verify-release.mjs';
import { PORT_TAKEN_EXIT } from '../packages/daemon/src/cli/start-notes.js';
import { printAddressBundle } from '../tools/build-print-address.mjs';
import { LINUX_UNINSTALL_COMMANDS } from '../packages/web/src/panels/UninstallLinux.js';
import { RELEASE_FILES } from '../tools/package-release.mjs';
import {
    publicKeyText,
    SIGNED_KINDS as TOOL_KINDS,
    signFile,
    statementText,
    verifyFile,
} from '../tools/update-signing.mjs';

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
/* the entry in Steam and its helper (docs/specs/steam-entry.md) */
const STEAM_ENTRY = ['gs-steam-entry', 'gs-steam-entry.mjs'];
/* the core's index of plugins, as the tag holds it: made-up ids, so no real plugin is named here */
/* the console launchers the release puts in bin/, read from the tool that packs it: [repo file, name] */
const LAUNCHERS = RELEASE_FILES.filter(([, to]) => to.startsWith('bin/') && to !== 'bin/mabel').map(
    ([from, to]) => [from, to.slice('bin/'.length)] as const,
);
const INDEX_PATH = 'packages/daemon/src/install/known-plugins.json';
const INDEX_IDS = ['alpha-game', 'beta-game', 'gamma-game'];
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
afterEach(() => {
    /* a test may leave read-only folders (a tarball's web/ at 0555): make them removable */
    execFileSync('chmod', ['-R', 'u+rwX', tmp]);
    fs.rmSync(tmp, { recursive: true, force: true });
});

/* ---- a fake release ---------------------------------------------------------------------- */

interface Tamper {
    /** another gs-steam-entry, the same in the release and its tag */
    steamEntry?: string;
    /** the daemon's own script, signed as it is (what `mabel status` prints) */
    daemon?: string;
    /** changes the unpacked tree after the manifest was made from it */
    tree?: (folder: string) => void;
    statementSignedBy?: crypto.KeyObject;
    manifestSignedBy?: crypto.KeyObject;
    releaseKeyInStatement?: crypto.KeyObject | null;
    notAfter?: string;
    manifestVersion?: string;
    tarballSha?: string;
    /** a tarball of the test's own making in place of the packed tree: the entry, the `.sha256` and
     * the download all describe these bytes, so a later check is the one that refuses it */
    tarballBytes?: Buffer;
    /** changes the Linux entry's fields after it was made from the tarball */
    linuxEntry?: (entry: Record<string, unknown>) => Record<string, unknown>;
    linuxSignedBy?: crypto.KeyObject;
    /** the kind the Linux entry is signed as (the Windows manifest's, to show it can't stand in) */
    linuxKind?: 'linuxManifest' | 'manifest';
    noLinuxEntry?: boolean;
    nodePinSha?: string;
    /** the statement's own text, when it must not come from the release tools (a bad date) */
    statementText?: string;
    statementSerial?: number;
    /** the tag's release-key.json, when it isn't the release's own statement */
    tagStatement?: string;
    /** a Node tarball of other bytes than the one every release in this test pins */
    newNode?: boolean;
    /** other text for a console launcher, the same in the release and its tag */
    launchers?: Record<string, string>;
}

const launcherText = (from: string, name: string, tamper: Tamper): Buffer | string =>
    tamper.launchers?.[name] ?? read(REPO, from);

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

function fakeNodeTarball(base: string, other = ''): Buffer {
    const nodeDir = path.join(base, `node-${NODE_VERSION}-linux-x64`);
    /* a /tmp mounted noexec: the program can't be run at all */
    write(
        path.join(nodeDir, 'bin/node'),
        `#!/bin/sh\n# ${other}\nif [ -f "$FAKE_STATE/noexec" ]; then echo "Permission denied" >&2; exit 126; fi\nif [ "$1" = --version ]; then echo ${NODE_VERSION}; exit 0; fi\nexec "${process.execPath}" "$@"\n`,
        0o755,
    );
    execFileSync('tar', ['-czf', path.join(base, NODE_FILE), '-C', base, path.basename(nodeDir)], {
        env: { ...process.env, COPYFILE_DISABLE: '1' },
    });
    return read(base, NODE_FILE);
}

/* the Linux entry and its signature, as the release tools make them, which a test's changes alter */
function linuxFiles(
    version: string,
    tarballBytes: Buffer,
    tamper: Tamper,
): Array<[string, Buffer]> {
    if (tamper.noLinuxEntry === true) return [];
    const made = {
        format: 1,
        product: 'mabel-linux',
        version,
        serial: tamper.statementSerial ?? 1,
        tarball: {
            name: `mabel-${version}.tar.gz`,
            url: `https://github.com/mabelguide/mabelguide/releases/download/v${version}/mabel-${version}.tar.gz`,
            size: tarballBytes.length,
            sha256: sha256(tarballBytes),
        },
        notes: 'notes',
    };
    const entry = Buffer.from(JSON.stringify((tamper.linuxEntry ?? (e => e))(made)));
    const signer = tamper.linuxSignedBy ?? tamper.manifestSignedBy!;
    return [
        ['linux-manifest.json', entry],
        [
            'linux-manifest.json.sig',
            Buffer.from(signFile(tamper.linuxKind ?? 'linuxManifest', entry, signer)),
        ],
    ];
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
    const folder = path.join(stage, `mabel-${version}`);
    write(path.join(folder, 'mabel.mjs'), tamper.daemon ?? daemonScript(version));
    write(path.join(folder, 'quickjs.wasm'), `quickjs ${version}`);
    write(path.join(folder, 'webp_enc.wasm'), 'webp');
    write(path.join(folder, 'webp_enc.LICENSE'), 'webp licence');
    write(path.join(folder, 'THIRD_PARTY_LICENSES.txt'), 'licences');
    write(path.join(folder, 'web/index.html'), `<html>${version}</html>`);
    write(path.join(folder, 'web/assets/app.js'), 'app');
    write(path.join(folder, 'README.md'), 'README.md');
    write(path.join(folder, 'PLUGIN-EXCEPTION.md'), 'PLUGIN-EXCEPTION.md');
    for (const name of ['LICENSE', 'THIRD_PARTY_NOTICES.md'])
        fs.cpSync(path.join(REPO, name), path.join(folder, name));
    for (const [from, name] of LAUNCHERS)
        write(path.join(folder, 'bin', name), launcherText(from, name, tamper), 0o755);
    fs.cpSync(path.join(REPO, 'deploy/mabel'), path.join(folder, 'bin/mabel'));
    for (const name of STEAM_ENTRY)
        fs.cpSync(path.join(REPO, 'deploy', name), path.join(folder, name));
    if (tamper.steamEntry !== undefined)
        write(path.join(folder, 'gs-steam-entry'), tamper.steamEntry);
    fs.cpSync(path.join(REPO, 'deploy/mabel.service'), path.join(folder, 'mabel.service'));
    fs.cpSync(path.join(LINUX, 'install-release.sh'), path.join(folder, 'install-release.sh'));
    fs.cpSync(path.join(LINUX, 'print-address.mjs'), path.join(folder, 'print-address.mjs'));

    /* the manifest: the Windows zip's own list, so it also names files only Windows has */
    const files = [
        'mabel.mjs',
        'quickjs.wasm',
        'webp_enc.wasm',
        'webp_enc.LICENSE',
        'THIRD_PARTY_LICENSES.txt',
        'web/index.html',
        'web/assets/app.js',
    ].map(rel => {
        const bytes = read(folder, rel);
        return { path: `app/${rel}`, size: bytes.length, sha256: sha256(bytes) };
    });
    files.push({ path: 'app/Mabel.exe', size: 3, sha256: sha256('exe') });
    const manifest = Buffer.from(
        JSON.stringify({
            format: 1,
            product: 'mabel-windows-tester',
            version: tamper.manifestVersion,
            files,
        }),
    );
    const releaseKeyText =
        tamper.releaseKeyInStatement === null ? null : publicKeyText(tamper.releaseKeyInStatement!);
    const statementString =
        tamper.statementText ??
        statementText(tamper.statementSerial ?? 1, releaseKeyText, tamper.notAfter!);
    const statement = Buffer.from(statementString);
    tamper.tree?.(folder);

    const tarball = path.join(base, `mabel-${version}.tar.gz`);
    execFileSync('tar', ['-czf', tarball, '-C', stage, `mabel-${version}`], {
        env: { ...process.env, COPYFILE_DISABLE: '1' },
    });
    const tarballBytes = tamper.tarballBytes ?? read(tarball);
    const downloads = new Map<string, Buffer>([
        [`mabel-${version}.tar.gz`, tarballBytes],
        [
            `mabel-${version}.tar.gz.sha256`,
            Buffer.from(`${tamper.tarballSha ?? sha256(tarballBytes)}  mabel-${version}.tar.gz\n`),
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
    linuxFiles(version, tarballBytes, tamper).forEach(([name, bytes]) => {
        downloads.set(name, bytes);
    });

    /* Node: a script that says its version and runs this test's own Node. One tarball per test, so
     * every release built in it pins the same bytes (the fake nodejs.org serves one file). */
    if (tamper.newNode === true) nodeTarball = fakeNodeTarball(base, version);
    else nodeTarball ??= fakeNodeTarball(base);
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
        ['deploy/mabel.service', read(REPO, 'deploy/mabel.service')],
        ['deploy/mabel', read(REPO, 'deploy/mabel')],
        ...LAUNCHERS.map(
            ([from, name]) => [from, Buffer.from(launcherText(from, name, tamper))] as const,
        ),
        ...STEAM_ENTRY.map(name => [`deploy/${name}`, read(REPO, 'deploy', name)] as const),
        ...(tamper.steamEntry === undefined
            ? []
            : [['deploy/gs-steam-entry', Buffer.from(tamper.steamEntry)] as const]),
        [
            'deploy/update-keys/release-key.json',
            Buffer.from(tamper.tagStatement ?? statementString),
        ],
        ['LICENSE', read(REPO, 'LICENSE')],
        ['THIRD_PARTY_NOTICES.md', read(REPO, 'THIRD_PARTY_NOTICES.md')],
        [INDEX_PATH, Buffer.from(JSON.stringify({ plugins: INDEX_IDS.map(id => ({ id })) }))],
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

/* what the packed daemon would print for `mabel status` */
const daemonScript = (version: string): string =>
    [
        `// fake daemon ${version}`,
        'if (process.argv[2] === "status") {',
        '  console.log("Mabel links:");',
        '  console.log("  Set up a phone or tablet: http://pc.local:4310/");',
        `  console.log("  If that doesn't open: ${ADDRESS}");`,
        '}',
        'if (process.argv[2] === "install-open") console.log("FAKE install-open ran");',
        '',
    ].join('\n');

/* ---- a local GitHub, raw host and nodejs.org -------------------------------------------------- */

interface Server {
    base: string;
    requests: string[];
    publish: (built: Built, latest?: boolean) => void;
    /** serves `body` at `url` with no Content-Length (so a size cap can't see it coming) */
    stream: (url: string, body: Buffer) => void;
    close: () => Promise<void>;
}

async function serve(): Promise<Server> {
    const routes = new Map<string, Buffer>();
    const streamed = new Set<string>();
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
            else if (streamed.has(url)) res.writeHead(200).end(body);
            else res.writeHead(200, { 'Content-Length': body.length }).end(body);
        }
    });
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
    const { port } = server.address() as AddressInfo;
    return {
        base: `http://127.0.0.1:${port}`,
        requests,
        stream(url, body) {
            routes.set(url, body);
            streamed.add(url);
        },
        publish(built, isLatest = true) {
            for (const [name, bytes] of built.downloads)
                routes.set(`/gh/releases/download/v${built.version}/${name}`, bytes);
            for (const [repoPath, bytes] of built.tagFiles)
                routes.set(`/raw/refs/tags/v${built.version}/${repoPath}`, bytes);
            routes.set(`/node/${NODE_VERSION}/${NODE_FILE}`, built.nodeTarball);
            if (isLatest) latest = built.version;
        },
        close: () => new Promise(done => server.close(() => done())),
    };
}

/* every `tar` call the PC made, in order */
const tarCalls = (pc: Pc): string[] => {
    const file = path.join(pc.state, 'tar-calls');
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean) : [];
};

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
    'readlink',
    'gzip',
    'find',
    'sort',
];

function pcTools(without: string[]): string {
    const bin = path.join(tmp, 'pc-bin');
    fs.mkdirSync(bin, { recursive: true });
    const fake = (name: string, body: string) =>
        write(path.join(bin, name), `#!/bin/sh\n${body}\n`, 0o755);
    for (const tool of REAL_TOOLS) {
        if (without.includes(tool)) continue;
        const found = (process.env.PATH ?? '')
            .split(path.delimiter)
            .map(dir => path.join(dir, tool))
            .find(file => fs.existsSync(file));
        if (found === undefined || fs.existsSync(path.join(bin, tool))) continue;
        if (tool === 'cp' || tool === 'mv')
            /* the real tool, which fails on the arguments FAKE_FAIL_CP / FAKE_FAIL_MV match (a full disk) */
            fake(
                tool,
                `pat="\${FAKE_FAIL_${tool.toUpperCase()}:-}"\n[ -z "$pat" ] || case "$*" in *$pat*) echo "${tool}: no space left on device" >&2; exit 1;; esac\nexec "${found}" "$@"`,
            );
        else if (tool === 'tar')
            /* the real tar, which records every call: the order of what it is asked to open is
             * what "nothing is unpacked unless the signature passes" is about */
            fake(tool, `echo "$*" >> "$FAKE_STATE/tar-calls"\nexec "${found}" "$@"`);
        else if (tool === 'shasum')
            /* run by its own path: macOS's wrapper finds its perl by the path it is called through,
             * which a link in this folder breaks (so the install tests ran on no Mac) */
            fake(tool, `exec "${found}" "$@"`);
        else if (tool === 'id')
            fake(
                tool,
                `if [ "$1" = -u ] && [ -n "\${FAKE_UID:-}" ]; then echo "$FAKE_UID"; exit 0; fi\nexec "${found}" "$@"`,
            );
        else fs.symlinkSync(found, path.join(bin, tool));
    }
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
                '  *show-environment*) [ ! -f "$FAKE_STATE/manager-down" ]; exit $? ;;',
                '  *daemon-reload*) [ ! -f "$FAKE_STATE/reload-fails" ]; exit $? ;;',
                '  *is-active*) [ -f "$FAKE_STATE/active" ]; exit $? ;;',
                /* a restart that fails has stopped the service, as the real one does */
                '  *restart*) if [ -f "$FAKE_STATE/restart-fails" ]; then rm -f "$FAKE_STATE/active"; exit 1; fi; if [ -f "$FAKE_STATE/restart-fails-once" ]; then rm -f "$FAKE_STATE/restart-fails-once" "$FAKE_STATE/active"; exit 1; fi; touch "$FAKE_STATE/active" ;;',
                '  *restart*|*start*) [ ! -f "$FAKE_STATE/restart-fails" ] || exit 1; touch "$FAKE_STATE/active" ;;',
                /* int-on-stop: Ctrl-C reaches the installer while it waits for the stop */
                '  *stop*) [ ! -f "$FAKE_STATE/stop-fails" ] || exit 1; [ ! -f "$FAKE_STATE/stop-fails-down" ] || { rm -f "$FAKE_STATE/active"; exit 1; }; [ ! -f "$FAKE_STATE/int-on-stop" ] || kill -INT "$PPID"; rm -f "$FAKE_STATE/active" ;;',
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
        args?: string[],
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
        run(extra = {}, without = [], script = STUB, args = []) {
            const env: Record<string, string> = {
                PATH: pcTools(without),
                HOME: home,
                TMPDIR: tmpdir,
                FAKE_STATE: state,
                MABEL_GITHUB_BASE: `${server.base}/gh`,
                MABEL_RAW_BASE: `${server.base}/raw`,
                MABEL_NODE_BASE: `${server.base}/node`,
                MABEL_WAIT_SECONDS: '5',
                /* nothing listens on port 1 (a privileged port): a Mabel on the machine running
                 * the tests, on its own 4310, can't change what an install here finds */
                MABEL_PORT: '1',
                MABEL_YAMA_FILE: path.join(state, 'no-yama'),
            };
            for (const [key, value] of Object.entries(extra)) {
                if (value === undefined) delete env[key];
                else env[key] = value;
            }
            return new Promise<Run>((resolve, reject) => {
                /* the script goes in on stdin, as `curl … | sh` gives it */
                const child = spawn('/bin/sh', ['-s', '--', ...args], {
                    env,
                    stdio: ['pipe', 'pipe', 'pipe'],
                });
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

/* the gaming PC's unit with its own lines left out, as the Linux installer writes a desktop's */
function desktopUnit(unit: string): string {
    const kept: string[] = [];
    let skipping = false;
    for (const line of unit.split('\n')) {
        if (line.startsWith('# gaming-pc-only: begin')) skipping = true;
        else if (line.startsWith('# gaming-pc-only: end')) skipping = false;
        else if (!skipping) kept.push(line);
    }
    return kept.join('\n');
}

/* a tar archive written byte by byte, so the hostile ones don't depend on which tar this is
 * (GNU and BSD tar don't share flags) */
type TarKind = 'file' | 'dir' | 'hardlink' | 'symlink' | 'chardev';
const TAR_TYPEFLAG: Record<TarKind, string> = {
    file: '0',
    hardlink: '1',
    symlink: '2',
    chardev: '3',
    dir: '5',
};
function tarEntry(name: string, kind: TarKind, body = '', linkname = ''): Buffer {
    const content = kind === 'file' ? Buffer.from(body) : Buffer.alloc(0);
    const header = Buffer.alloc(512);
    const octal = (value: number, width: number) => `${value.toString(8).padStart(width, '0')}\0`;
    header.write(name, 0, 100);
    header.write(octal(kind === 'dir' ? 0o755 : 0o644, 7), 100);
    header.write(octal(0, 7), 108);
    header.write(octal(0, 7), 116);
    header.write(octal(content.length, 11), 124);
    header.write(octal(1_700_000_000, 11), 136);
    header.write('        ', 148);
    header.write(TAR_TYPEFLAG[kind], 156);
    header.write(linkname, 157, 100);
    header.write('ustar\0', 257);
    header.write('00', 263);
    const sum = header.reduce((total, byte) => total + byte, 0);
    header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
    const padding = Buffer.alloc((512 - (content.length % 512)) % 512);
    return Buffer.concat([header, content, padding]);
}
const tarGz = (entries: Buffer[]): Buffer =>
    zlib.gzipSync(Buffer.concat([...entries, Buffer.alloc(1024)]));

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
    it('LINUXINSTALL-01, 08, 09, 10, 11, 12, 32: installs the latest release under the home folder and shows the address and QR', async () => {
        server.publish(build('1.2.2', {}), false);
        const latest = build(VERSION);
        server.publish(latest);
        const pc = newPc(server);
        const run = await pc.run();
        expect(run.err).not.toMatch(/^Mabel install:/m);
        expect(run.code).toBe(0);
        expect(run.out).toContain(`Installing Mabel ${VERSION}`);
        /* LINUXINSTALL-09: the app, the command and the unit are under the home folder, and no more */
        const data = path.join(pc.home, '.local/share/mabel');
        expect(read(data, 'mabel.mjs').toString()).toContain(`fake daemon ${VERSION}`);
        expect(read(data, 'web/index.html').toString()).toContain(VERSION);
        /* PLUGINS-69: the tarball holds no plugin, so the install makes no plugins folder */
        expect(fs.existsSync(path.join(data, 'plugins'))).toBe(false);
        expect(fs.readFileSync(path.join(data, '.mabel-version'), 'utf8').trim()).toBe(VERSION);
        for (const folder of ['installed', 'local-assets', 'downloads'])
            expect(fs.statSync(path.join(data, folder)).isDirectory()).toBe(true);
        /* LINUXINSTALL-10: its own Node, with the sha256 it was checked against */
        expect(fs.readFileSync(path.join(data, 'node/.mabel-node-sha256'), 'utf8').trim()).toBe(
            latest.nodeSha,
        );
        expect(fs.statSync(path.join(pc.home, '.local/bin/mabel')).mode & 0o111).not.toBe(0);
        /* LINUXINSTALL-26: the desktop's unit, the release's own without the gaming PC's lines */
        expect(read(pc.home, '.config/systemd/user/mabel.service').toString()).toBe(
            desktopUnit(read(REPO, 'deploy/mabel.service').toString()),
        );
        /* the unit is enabled and started, as the player, with systemctl --user only */
        const calls = pc.calls();
        expect(calls).toContain('--user daemon-reload');
        expect(calls).toContain('--user enable mabel.service');
        expect(calls).toContain('--user restart mabel.service');
        /* LINUXINSTALL-15: the only system program called was systemctl --user */
        expect(calls.every(c => c.startsWith('--user '))).toBe(true);
        expect(fs.existsSync(path.join(pc.state, 'forbidden'))).toBe(false);
        /* only these two folders of the home folder were written, and the temporary one is gone */
        expect(fs.readdirSync(pc.home).sort()).toEqual(['.config', '.local']);
        expect(fs.readdirSync(pc.tmpdir)).toEqual([]);
        /* the daemon's own links, and a QR that decodes to the IP address link */
        expect(run.out).toContain("If that doesn't open: " + ADDRESS);
        expect(decodeQr(run.out)).toBe(ADDRESS);
        expect(run.out).toContain(`Mabel ${VERSION} is installed and running.`);
        /* LINUXINSTALL-26: install-open is the last thing it says */
        expect(run.out.trimEnd().endsWith('FAKE install-open ran')).toBe(true);
        /* LINUXINSTALL-32: every file of the tag is asked for by refs/tags/, never by a bare name
         * that a branch could share */
        const raw = server.requests.filter(r => r.startsWith('GET /raw/'));
        expect(raw.length).toBeGreaterThan(8);
        expect(raw.every(r => r.startsWith(`GET /raw/refs/tags/v${VERSION}/`))).toBe(true);
    });

    it('LINUXINSTALL-01: MABEL_VERSION installs that release, with or without the v', async () => {
        server.publish(build('1.2.2', {}), false);
        server.publish(build(VERSION));
        for (const spelled of ['1.2.2', 'v1.2.2']) {
            const pc = newPc(server);
            const run = await pc.run({ MABEL_VERSION: spelled });
            expect(run.code, run.err).toBe(0);
            expect(read(pc.home, '.local/share/mabel/mabel.mjs').toString()).toContain(
                'fake daemon 1.2.2',
            );
            fs.rmSync(pc.home, { recursive: true, force: true });
        }
        const pc = newPc(server);
        for (const bad of ['1.2', '1.2.3.4', '../1.2.3', '1.2.x', 'latest', '1..3'])
            expect((await pc.run({ MABEL_VERSION: bad })).code, bad).toBe(1);
        expect(fs.readdirSync(pc.home)).toEqual([]);
    });

    it("LINUXINSTALL-13: a second run changes nothing and says so; a new release replaces the app and keeps the player's folders", async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        const data = path.join(pc.home, '.local/share/mabel');
        write(path.join(data, 'installed/mine/manifest.json'), 'a plugin the player added');
        write(path.join(data, 'local-assets/map.png'), 'a built map');
        write(path.join(data, 'downloads/file.bin'), 'a download');
        const before = listing(pc.home);
        const callsBefore = pc.calls().length;

        const again = await pc.run();
        expect(again.code).toBe(0);
        expect(again.out).toContain(
            `Nothing to change: Mabel ${VERSION} was already installed and is running.`,
        );
        expect(again.out).not.toMatch(/^\s+(installed|wrote|put|started|stopped|made)/m);
        expect(again.out).toContain('already as it should be');
        expect(listing(pc.home)).toEqual(before);
        const later = pc.calls().slice(callsBefore);
        expect(later.some(c => /restart|stop|start/.test(c))).toBe(false);

        server.publish(build('1.3.0'));
        const update = await pc.run();
        expect(update.code).toBe(0);
        expect(update.out).toContain('stopped Mabel to replace it');
        expect(update.out).toContain('installed Mabel 1.3.0');
        expect(read(data, 'mabel.mjs').toString()).toContain('fake daemon 1.3.0');
        expect(read(data, 'installed/mine/manifest.json').toString()).toBe(
            'a plugin the player added',
        );
        expect(read(data, 'local-assets/map.png').toString()).toBe('a built map');
        expect(read(data, 'downloads/file.bin').toString()).toBe('a download');
        expect(pc.calls().slice(callsBefore)).toContain('--user restart mabel.service');
    });

    it('LINUXINSTALL-11: a service that has stopped is started again, though nothing changed', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        await pc.run();
        fs.rmSync(path.join(pc.state, 'active'));
        const before = pc.calls().length;
        const again = await pc.run();
        expect(again.code).toBe(0);
        expect(pc.calls().slice(before)).toContain('--user restart mabel.service');
    });

    it('LINUXINSTALL-11: fails, saying where the log is, when Mabel never answers', async () => {
        server.publish(build(VERSION, { daemon: 'process.exit(1)\n' }));
        const pc = newPc(server);
        const run = await pc.run({ MABEL_WAIT_SECONDS: '1' });
        expect(run.code).toBe(1);
        expect(run.err).toContain("didn't answer within 1 seconds");
        expect(run.err).toContain('journalctl --user -u mabel');
    });

    /* a program of the player's own holding the port, on a port the system gave this test */
    async function holdPort(): Promise<{ port: string; close: () => Promise<void> }> {
        const holder = net.createServer(socket => socket.end());
        await new Promise<void>(resolve => holder.listen(0, '127.0.0.1', resolve));
        const address = holder.address();
        const port = typeof address === 'object' && address !== null ? address.port : 0;
        expect(port).toBeGreaterThan(0);
        return { port: String(port), close: () => new Promise(done => holder.close(() => done())) };
    }

    it('LINUXINSTALL-38 (b): the unit leaves a start that found its port taken stopped, and the installed unit has it', async () => {
        const unit = fs.readFileSync(path.join(REPO, 'deploy/mabel.service'), 'utf8');
        expect(unit).toContain(`\nRestartPreventExitStatus=${PORT_TAKEN_EXIT}\n`);
        server.publish(build(VERSION));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        expect(read(pc.home, '.config/systemd/user/mabel.service').toString()).toContain(
            `\nRestartPreventExitStatus=${PORT_TAKEN_EXIT}\n`,
        );
    });

    it('LINUXINSTALL-38 (c): a port another program holds is said so, and no success is claimed', async () => {
        server.publish(build(VERSION, { daemon: 'process.exit(1)\n' }));
        const pc = newPc(server);
        const held = await holdPort();
        try {
            const run = await pc.run({ MABEL_PORT: held.port });
            expect(run.code).toBe(1);
            expect(run.err).toContain(`Another program is using port ${held.port}`);
            expect(run.err).not.toContain("didn't answer");
            expect(run.out).not.toContain('installed and running');
            expect(pc.calls().filter(c => c.includes('restart'))).toEqual([]);
        } finally {
            await held.close();
        }
    });

    it('LINUXINSTALL-38 (c): a Mabel already answering that is not this install is not "installed and running"', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        const held = await holdPort();
        try {
            const run = await pc.run({ MABEL_PORT: held.port });
            expect(run.code).toBe(1);
            expect(run.err).toContain(`Another Mabel is already answering on port ${held.port}`);
            expect(run.out).not.toContain('installed and running');
            expect(pc.calls().filter(c => c.includes('restart'))).toEqual([]);
        } finally {
            await held.close();
        }
    });

    it('LINUXINSTALL-12: with no home-network address it says so and draws no QR', async () => {
        server.publish(build(VERSION, { daemon: 'console.log("Mabel links:");\n' }));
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
            MABEL_YAMA_FILE: path.join(quiet.state, 'ptrace_scope'),
        });
        expect(none.out).not.toContain('ptrace_scope');

        fs.rmSync(quiet.home, { recursive: true, force: true });
        fs.mkdirSync(quiet.home);
        const yama = path.join(quiet.state, 'ptrace_scope');
        write(yama, '1\n');
        const run = await quiet.run({ MABEL_YAMA_FILE: yama });
        expect(run.code).toBe(0);
        expect(run.out).toContain('kernel.yama.ptrace_scope is 1');
        expect(run.out).toContain('mabel run -- ');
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

    it.each(['curl', 'tar', 'systemctl', 'mktemp', 'gzip', 'find', 'sort'])(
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
        /* the honest tarball and entry: only the `.sha256` file is wrong */
        const built = build(VERSION, { tarballSha: sha256('something else') });
        server.publish(built);
        const pc = newPc(server);
        const run = await pc.run();
        expect(run.code).toBe(1);
        expect(run.err).toContain(`mabel-${VERSION}.tar.gz doesn't match its sha256`);
        expect(run.err).not.toContain('readable archive');
        expect(fs.readdirSync(pc.home)).toEqual([]);
        expect(fs.readdirSync(pc.tmpdir)).toEqual([]);
    });

    it.each([
        ['a release with no Linux entry', () => ({ noLinuxEntry: true })],
        [
            'a Linux entry that names another tarball',
            () => ({
                linuxEntry: (e: Record<string, unknown>) => ({
                    ...e,
                    tarball: { ...(e.tarball as object), sha256: 'a'.repeat(64) },
                }),
            }),
        ],
        ['a Linux entry signed by another key', () => ({ linuxSignedBy: otherKey })],
    ] as Array<[string, () => Tamper]>)(
        'LINUXINSTALL-20: the stub refuses %s, and installs nothing',
        async (_name, tamper) => {
            server.publish(build(VERSION, tamper()));
            const pc = newPc(server);
            const run = await pc.run();
            expect(run.code).toBe(1);
            expect(run.err).toMatch(
                /the release failed its checks|404|couldn't download|not found/i,
            );
            expect(fs.readdirSync(pc.home)).toEqual([]);
            expect(fs.readdirSync(pc.tmpdir)).toEqual([]);
            /* the order: no tar call names the release's tarball (list or unpack) */
            expect(tarCalls(pc).filter(c => c.includes(`mabel-${VERSION}.tar.gz`))).toEqual([]);
        },
    );

    it('LINUXINSTALL-20: a good release is checked first, then listed and unpacked (the order the others rely on)', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        const run = await pc.run();
        expect(run.code).toBe(0);
        expect(run.out).toContain('signed entry and tarball checked');
        const onTarball = tarCalls(pc).filter(c => c.includes(`mabel-${VERSION}.tar.gz`));
        expect(onTarball.length).toBeGreaterThanOrEqual(3);
    });

    it('LINUXINSTALL-05: a tarball holding a link, a device, an absolute name or a .. name is refused before it is unpacked', async () => {
        const top = `mabel-${VERSION}`;
        const kinds: Record<string, Buffer[]> = {
            symlink: [tarEntry(`${top}/`, 'dir'), tarEntry(`${top}/web`, 'symlink', '', '/etc')],
            hardlink: [
                tarEntry(`${top}/`, 'dir'),
                tarEntry(`${top}/web`, 'hardlink', '', '/etc/passwd'),
            ],
            device: [tarEntry(`${top}/`, 'dir'), tarEntry(`${top}/null`, 'chardev')],
            dotdot: [tarEntry(`${top}/`, 'dir'), tarEntry('../mabel.mjs', 'file', 'x')],
            dotdotInside: [tarEntry(`${top}/../../x`, 'file', 'x')],
            absolute: [tarEntry('/tmp/mabel-linux-test-evil', 'file', 'x')],
        };
        for (const [kind, entries] of Object.entries(kinds)) {
            const built = build(VERSION, { tarballBytes: tarGz(entries) });
            server.publish(built);
            const pc = newPc(server);
            const run = await pc.run();
            expect(run.code, kind).toBe(1);
            expect(run.err, kind).toMatch(/holds a link|leaves its folder/);
            expect(fs.readdirSync(pc.home), kind).toEqual([]);
            expect(fs.readdirSync(pc.tmpdir), kind).toEqual([]);
            expect(fs.existsSync('/tmp/mabel-linux-test-evil'), kind).toBe(false);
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
        /* only the question whether the user manager answers */
        expect(pc.calls()).toEqual(['--user show-environment']);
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

    it('LINUXINSTALL-02: running as root (sudo sh, a root shell) is refused, not noted', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        const run = await pc.run({ FAKE_UID: '0' });
        expect(run.code).toBe(1);
        expect(run.err).toMatch(/not as root|without sudo/);
        expect(run.err).toContain('Nothing was installed.');
        expect(server.requests).toEqual([]);
        expect(fs.readdirSync(pc.home)).toEqual([]);
    });

    it('LINUXINSTALL-02: a systemd user manager that does not answer is refused before any download', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        write(path.join(pc.state, 'manager-down'), '');
        const run = await pc.run();
        expect(run.code).toBe(1);
        expect(run.err).toContain("systemd's user manager didn't answer");
        expect(run.err).toContain('Nothing was installed.');
        expect(server.requests).toEqual([]);
        expect(fs.readdirSync(pc.home)).toEqual([]);
    });

    it('LINUXINSTALL-03: a temporary folder that cannot run programs (noexec) is named as the problem', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        write(path.join(pc.state, 'noexec'), '');
        const run = await pc.run();
        expect(run.code).toBe(1);
        expect(run.err).toContain('noexec');
        expect(run.err).toContain('TMPDIR');
        expect(run.err).not.toContain("Node unpacked isn't");
        expect(fs.readdirSync(pc.home)).toEqual([]);
        expect(fs.readdirSync(pc.tmpdir)).toEqual([]);
    });

    it('LINUXINSTALL-31: a download bigger than its cap is refused even when curl was told no length', async () => {
        server.publish(build(VERSION));
        server.stream(
            `/raw/refs/tags/v${VERSION}/deploy/linux/node-pin`,
            Buffer.alloc(5_000_001, 97),
        );
        const pc = newPc(server);
        const run = await pc.run();
        expect(run.code).toBe(1);
        expect(run.err).toContain("couldn't download");
        expect(fs.readdirSync(pc.home)).toEqual([]);
        expect(fs.readdirSync(pc.tmpdir)).toEqual([]);
    });

    /* what curl 8.14 leaves of a bigger one, exiting 0, when --retry is on */
    it('LINUXINSTALL-31: a download that reaches its cap is refused: it may be a bigger one cut off', async () => {
        server.publish(build(VERSION));
        server.stream(
            `/raw/refs/tags/v${VERSION}/deploy/linux/node-pin`,
            Buffer.alloc(5_000_000, 97),
        );
        const pc = newPc(server);
        const run = await pc.run();
        expect(run.code).toBe(1);
        expect(run.err).toContain("couldn't download");
        expect(fs.readdirSync(pc.home)).toEqual([]);
        expect(fs.readdirSync(pc.tmpdir)).toEqual([]);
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

describe('updates, reruns and what they leave behind', () => {
    const dataOf = (pc: Pc): string => path.join(pc.home, '.local/share/mabel');
    const installed = (pc: Pc): string =>
        fs.readFileSync(path.join(dataOf(pc), '.mabel-version'), 'utf8').trim();
    const leftovers = (pc: Pc): string[] =>
        fs.readdirSync(dataOf(pc)).filter(n => n.startsWith('.new-') || n.startsWith('.old-'));
    const active = (pc: Pc): boolean => fs.existsSync(path.join(pc.state, 'active'));
    const readOnlyFolders = (folder: string): void => {
        for (const rel of ['web/assets', 'web']) fs.chmodSync(path.join(folder, rel), 0o555);
    };

    it('PLUGINS-72: an install made when the tarball held plugins keeps them through an update and a rerun, and says nothing of them', async () => {
        server.publish(build('1.2.3'));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        /* what an older tarball put in the data folder: two plugins, one with a player's file */
        write(path.join(dataOf(pc), 'plugins/n64/manifest.json'), '{"id":"n64"}');
        write(path.join(dataOf(pc), 'plugins/n64/live.js'), 'old code');
        write(path.join(dataOf(pc), 'plugins/doom/manifest.json'), '{"id":"doom"}');
        server.publish(build('1.3.0'));
        const update = await pc.run();
        expect(update.code, update.err).toBe(0);
        expect(installed(pc)).toBe('1.3.0');
        expect(read(dataOf(pc), 'plugins/n64/manifest.json').toString()).toBe('{"id":"n64"}');
        expect(read(dataOf(pc), 'plugins/n64/live.js').toString()).toBe('old code');
        expect(read(dataOf(pc), 'plugins/doom/manifest.json').toString()).toBe('{"id":"doom"}');
        /* a rerun of the same release sees nothing to change: the folder isn't compared */
        const again = await pc.run();
        expect(again.code, again.err).toBe(0);
        expect(again.out).toContain('Nothing to change');
        expect(leftovers(pc)).toEqual([]);
    });

    it('LINUXINSTALL-27: a tarball whose folders are read-only (mode 0555) installs and updates, and leaves no temporary folder', async () => {
        const pc = newPc(server);
        for (const version of ['1.2.3', '1.3.0', '1.4.0']) {
            server.publish(build(version, { tree: readOnlyFolders }));
            const run = await pc.run();
            expect(run.code, `${version}: ${run.err}`).toBe(0);
            expect(installed(pc)).toBe(version);
            expect(read(dataOf(pc), 'web/index.html').toString()).toContain(version);
            expect(fs.readdirSync(pc.tmpdir), version).toEqual([]);
            expect(leftovers(pc)).toEqual([]);
            /* the copy is the player's: writable by them, so a later update can replace it */
            expect(fs.statSync(path.join(dataOf(pc), 'web')).mode & 0o200).not.toBe(0);
        }
    });

    it('LINUXINSTALL-27: a copy that fails while a new Node is copied leaves the old install running and untouched', async () => {
        server.publish(build('1.2.3'));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        const nodeBefore = read(dataOf(pc), 'node/.mabel-node-sha256').toString();
        const callsBefore = pc.calls().length;
        server.publish(build('1.3.0', { newNode: true }));
        const run = await pc.run({ FAKE_FAIL_CP: '/node' });
        expect(run.code).toBe(1);
        expect(run.err).toContain('no space left on device');
        expect(installed(pc)).toBe('1.2.3');
        expect(read(dataOf(pc), 'mabel.mjs').toString()).toContain('fake daemon 1.2.3');
        expect(read(dataOf(pc), 'web/index.html').toString()).toContain('1.2.3');
        expect(read(dataOf(pc), 'node/.mabel-node-sha256').toString()).toBe(nodeBefore);
        expect(leftovers(pc)).toEqual([]);
        /* it was never stopped: the new files weren't in place */
        expect(active(pc)).toBe(true);
        expect(
            pc
                .calls()
                .slice(callsBefore)
                .some(c => /stop|restart/.test(c)),
        ).toBe(false);
        expect(fs.readdirSync(pc.tmpdir)).toEqual([]);
    });

    it('LINUXINSTALL-27: a move that fails half way puts the old install back, and starts it again', async () => {
        server.publish(build('1.2.3'));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        server.publish(build('1.3.0'));
        const run = await pc.run({ FAKE_FAIL_MV: '.new-*web' });
        expect(run.code).toBe(1);
        expect(run.err).toContain('put back');
        expect(installed(pc)).toBe('1.2.3');
        expect(read(dataOf(pc), 'mabel.mjs').toString()).toContain('fake daemon 1.2.3');
        expect(read(dataOf(pc), 'web/index.html').toString()).toContain('1.2.3');
        expect(leftovers(pc)).toEqual([]);
        expect(active(pc)).toBe(true);
        /* and what it left is a real 1.2.3: running the line again for 1.2.3 changes nothing */
        server.publish(build('1.2.3'));
        const again = await pc.run({ MABEL_VERSION: '1.2.3' });
        expect(again.code, again.err).toBe(0);
        expect(again.out).toContain('already as it should be');
    });

    const strays = (pc: Pc): string[] =>
        ['.local/bin', '.config/systemd/user']
            .flatMap(rel => fs.readdirSync(path.join(pc.home, rel)))
            .filter(n => n.startsWith('.mabel'));
    const stopped = (pc: Pc, before: number): boolean =>
        pc
            .calls()
            .slice(before)
            .some(c => /\bstop\b|restart/.test(c));
    /* 1.2.3 installed, and its command and unit then edited by hand, so the next run must replace both */
    const installedTwo = async (): Promise<Pc> => {
        server.publish(build('1.2.3'));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        for (const rel of ['.local/bin/mabel', '.config/systemd/user/mabel.service'])
            fs.appendFileSync(path.join(pc.home, rel), '# an edit\n');
        return pc;
    };

    it.each([
        ['the unit folder is read-only', 'unit-folder'],
        ['~/.local/bin/mabel is a folder', 'command-folder'],
        ['a full disk while the command is written', 'full-command'],
    ])(
        'LINUXINSTALL-33: with %s, nothing is stopped or changed, and no copy is left',
        async (_name, how) => {
            const pc = await installedTwo();
            const before = pc.calls().length;
            const command = path.join(pc.home, '.local/bin/mabel');
            const extra: Record<string, string> = {};
            if (how === 'unit-folder')
                fs.chmodSync(path.join(pc.home, '.config/systemd/user'), 0o555);
            if (how === 'command-folder') {
                fs.rmSync(command);
                fs.mkdirSync(command);
            }
            if (how === 'full-command') extra.FAKE_FAIL_CP = 'bin/mabel';
            server.publish(build('1.3.0'));
            const run = await pc.run(extra);
            expect(run.code).toBe(1);
            expect(run.err).toContain('Nothing was changed');
            expect(installed(pc)).toBe('1.2.3');
            expect(read(dataOf(pc), 'web/index.html').toString()).toContain('1.2.3');
            expect(active(pc)).toBe(true);
            expect(stopped(pc, before)).toBe(false);
            expect(leftovers(pc)).toEqual([]);
            expect(fs.readdirSync(dataOf(pc)).filter(n => n.startsWith('.new-'))).toEqual([]);
            expect(strays(pc)).toEqual([]);
        },
    );

    it('LINUXINSTALL-33: a move of the command that fails after the swap puts the old install back, the old command too, and starts it', async () => {
        const pc = await installedTwo();
        const command = path.join(pc.home, '.local/bin/mabel');
        const oldCommand = read(command);
        server.publish(build('1.3.0'));
        const run = await pc.run({ FAKE_FAIL_MV: '.mabel.new-' });
        expect(run.code).toBe(1);
        expect(run.err).toContain('put back');
        expect(run.err).toContain('running again');
        expect(installed(pc)).toBe('1.2.3');
        expect(read(dataOf(pc), 'web/index.html').toString()).toContain('1.2.3');
        expect(read(command).equals(oldCommand)).toBe(true);
        expect(active(pc)).toBe(true);
        expect(leftovers(pc)).toEqual([]);
        expect(strays(pc)).toEqual([]);
    });

    it('LINUXINSTALL-33: a restart that fails after the old was stopped puts the old install back and starts it, and says so', async () => {
        const pc = await installedTwo();
        server.publish(build('1.3.0'));
        write(path.join(pc.state, 'restart-fails-once'), '');
        const run = await pc.run();
        expect(run.code).toBe(1);
        expect(run.err).toContain("couldn't start Mabel");
        expect(run.err).toContain('Mabel is running again');
        expect(installed(pc)).toBe('1.2.3');
        expect(read(dataOf(pc), 'mabel.mjs').toString()).toContain('fake daemon 1.2.3');
        expect(active(pc)).toBe(true);
        expect(leftovers(pc)).toEqual([]);
        /* the next run installs 1.3.0 for real */
        const again = await pc.run();
        expect(again.code, again.err).toBe(0);
        expect(installed(pc)).toBe('1.3.0');
    });

    it('LINUXINSTALL-33: when the old one will not start either, it says Mabel is stopped', async () => {
        const pc = await installedTwo();
        server.publish(build('1.3.0'));
        write(path.join(pc.state, 'restart-fails'), '');
        const run = await pc.run();
        expect(run.code).toBe(1);
        expect(run.err).toContain('Mabel is STOPPED');
        expect(installed(pc)).toBe('1.2.3');
        expect(active(pc)).toBe(false);
    });

    it('LINUXINSTALL-34: no temporary copy of the unit is left, and what an interrupted run left is removed', async () => {
        const pc = await installedTwo();
        expect(strays(pc)).toEqual([]);
        const data = dataOf(pc);
        const dead = 2147480000;
        write(path.join(data, `.new-${dead}/web/x`), 'x');
        write(path.join(data, `.old-${dead}/node/x`), 'x');
        fs.chmodSync(path.join(data, `.old-${dead}/node`), 0o555);
        write(path.join(pc.home, `.local/bin/.mabel.new-${dead}`), 'x');
        write(path.join(pc.home, `.config/systemd/user/.mabel.service.desktop-${dead}`), 'x');
        server.publish(build('1.2.3'));
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        expect(leftovers(pc)).toEqual([]);
        expect(strays(pc)).toEqual([]);
        expect(run.out).toContain('left by an install that was interrupted');
    });

    it('LINUXINSTALL-35: when the old install cannot be put back, it says so and keeps what is left of it', async () => {
        const pc = await installedTwo();
        server.publish(build('1.3.0'));
        /* the new web/ cannot go in, and the old web/ cannot come back */
        const run = await pc.run({ FAKE_FAIL_MV: 'web /*mabel/web' });
        expect(run.code).toBe(1);
        expect(run.err).toContain('could NOT be fully put back');
        expect(run.err).not.toContain('The old install is put back');
        expect(fs.readdirSync(dataOf(pc)).filter(n => n.startsWith('.old-'))).toHaveLength(1);
    });

    describe('the swap, and what ends it', () => {
        const unitOf = (pc: Pc): string => path.join(pc.home, '.config/systemd/user/mabel.service');

        it('LINUXINSTALL-34: what a killed run left of the old install stays until this run has a new one that answers', async () => {
            const pc = await installedTwo();
            const dead = 2147480000;
            const stale = path.join(dataOf(pc), `.old-${dead}`);
            write(path.join(stale, 'web/index.html'), 'the only copy');
            server.publish(build('1.3.0'));
            const failed = await pc.run({ FAKE_FAIL_CP: 'bin/mabel' });
            expect(failed.code).toBe(1);
            expect(read(stale, 'web/index.html').toString()).toBe('the only copy');
            const run = await pc.run();
            expect(run.code, run.err).toBe(0);
            expect(fs.existsSync(stale)).toBe(false);
        });

        it("LINUXINSTALL-34: a stale copy made by a put-back is removed, a live run's folders are left alone", async () => {
            const pc = await installedTwo();
            const dead = 2147480000;
            const live = spawn('sleep', ['30']);
            try {
                const livePid = live.pid;
                expect(livePid).toBeDefined();
                const mine = [`.new-${livePid}/web/x`, `.old-${livePid}/web/x`];
                for (const rel of mine) write(path.join(dataOf(pc), rel), 'x');
                const strayBack = [
                    path.join(pc.home, `.local/bin/.mabel.back-${dead}`),
                    path.join(pc.home, `.config/systemd/user/.mabel.service.back-${dead}`),
                ];
                for (const file of strayBack) write(file, 'x');
                server.publish(build('1.3.0'));
                const run = await pc.run();
                expect(run.code, run.err).toBe(0);
                for (const file of strayBack) expect(fs.existsSync(file)).toBe(false);
                for (const rel of mine)
                    expect(fs.existsSync(path.join(dataOf(pc), rel))).toBe(true);
            } finally {
                live.kill();
            }
        });

        it('LINUXINSTALL-33: a failed move of only the command keeps the version record', async () => {
            const pc = await installedTwo();
            fs.writeFileSync(unitOf(pc), read(pc.home, '.config/systemd/user/mabel.service'));
            server.publish(build('1.2.3'));
            const run = await pc.run({ FAKE_FAIL_MV: '.mabel.new-' });
            expect(run.code).toBe(1);
            expect(installed(pc)).toBe('1.2.3');
            /* so an older release is still refused afterwards */
            server.publish(build('1.0.0'));
            const older = await pc.run();
            expect(older.err).toContain('1.2.3 is installed');
        });

        it('LINUXINSTALL-33: Ctrl-C while the service is being stopped does not leave it stopped', async () => {
            const pc = await installedTwo();
            write(path.join(pc.state, 'int-on-stop'), '');
            server.publish(build('1.3.0'));
            const run = await pc.run();
            expect(run.code, run.err).toBe(0);
            expect(installed(pc)).toBe('1.3.0');
            expect(active(pc)).toBe(true);
        });

        it('LINUXINSTALL-33: an unplanned end after the stop (a closed terminal) puts the old install back and starts it', async () => {
            const pc = await installedTwo();
            const built = build('1.3.0');
            const data = dataOf(pc);
            const installer = path.join(built.dirs.stage, 'mabel-1.3.0/install-release.sh');
            const sha = read(data, 'node/.mabel-node-sha256').toString().trim();
            /* the reader gone after the line that says the new files are in (never a count of lines: the lines before the swap change): the installer's next echo meets SIGPIPE, as on a closed terminal (it ignores the signal itself after the stop) */
            const run = await pc.run(
                {},
                [],
                `sh "${installer}" --node "${path.join(data, 'node')}" --node-sha256 ${sha} < /dev/null | { while read -r line; do case "$line" in *"installed Mabel"*) break ;; esac; done; }\n`,
            );
            expect(run.err).toContain('The old install is put back');
            expect(installed(pc)).toBe('1.2.3');
            expect(read(data, 'web/index.html').toString()).toContain('1.2.3');
            expect(active(pc)).toBe(true);
            expect(leftovers(pc)).toEqual([]);
        });

        it('LINUXINSTALL-33: a service that was not running and a new release that does not answer keep the old install, and say where', async () => {
            const pc = await installedTwo();
            fs.rmSync(path.join(pc.state, 'active'));
            server.publish(
                build('1.3.0', { daemon: '// fake daemon 1.3.0 crashes\nprocess.exit(1)\n' }),
            );
            const run = await pc.run({ MABEL_WAIT_SECONDS: '1' });
            expect(run.code).toBe(1);
            expect(run.err).toContain("didn't answer within 1 seconds");
            const kept = fs.readdirSync(dataOf(pc)).filter(n => n.startsWith('.old-'));
            expect(kept).toHaveLength(1);
            expect(read(dataOf(pc), kept[0] ?? '', 'web/index.html').toString()).toContain('1.2.3');
            expect(run.err).toContain(kept[0] ?? 'no folder');
        });

        it('LINUXINSTALL-38 (c): an update that stopped the service and finds its port taken puts the old install back', async () => {
            const pc = await installedTwo();
            server.publish(build('1.3.0', { daemon: 'process.exit(1)\n' }));
            const holder = net.createServer(socket => socket.end());
            await new Promise<void>(resolve => holder.listen(0, '127.0.0.1', resolve));
            const address = holder.address();
            const port = String(typeof address === 'object' && address !== null ? address.port : 0);
            try {
                const run = await pc.run({ MABEL_PORT: port });
                expect(run.code).toBe(1);
                expect(run.err).toContain(`Another program is using port ${port}`);
                expect(run.out).not.toContain('installed and running');
                expect(installed(pc)).toBe('1.2.3');
            } finally {
                await new Promise<void>(done => holder.close(() => done()));
            }
        });

        it('LINUXINSTALL-33: a stop that fails, with the service still running, never says Mabel is stopped', async () => {
            const pc = await installedTwo();
            write(path.join(pc.state, 'stop-fails'), '');
            write(path.join(pc.state, 'restart-fails'), '');
            server.publish(build('1.3.0'));
            const run = await pc.run();
            expect(run.code).toBe(1);
            expect(run.err).toContain("couldn't stop Mabel");
            expect(run.err).not.toContain('STOPPED');
            expect(installed(pc)).toBe('1.2.3');
            expect(active(pc)).toBe(true);
        });

        it('LINUXINSTALL-34: a service that was off and a new release that cannot be started keep the old install, and say where', async () => {
            const pc = await installedTwo();
            fs.rmSync(path.join(pc.state, 'active'));
            write(path.join(pc.state, 'restart-fails'), '');
            server.publish(build('1.3.0'));
            const run = await pc.run();
            expect(run.code).toBe(1);
            expect(run.err).toContain("couldn't start Mabel");
            const kept = fs.readdirSync(dataOf(pc)).filter(n => n.startsWith('.old-'));
            expect(kept).toHaveLength(1);
            expect(read(dataOf(pc), kept[0] ?? '', 'web/index.html').toString()).toContain('1.2.3');
            expect(run.err).toContain(kept[0] ?? 'no folder');
        });

        it('LINUXINSTALL-33: a stop that fails after it took the service down starts Mabel again, and says so', async () => {
            const pc = await installedTwo();
            write(path.join(pc.state, 'stop-fails-down'), '');
            server.publish(build('1.3.0'));
            const run = await pc.run();
            expect(run.code).toBe(1);
            expect(run.err).toContain("couldn't stop Mabel");
            expect(run.err).toContain('Mabel is running again');
            expect(installed(pc)).toBe('1.2.3');
            expect(active(pc)).toBe(true);
        });

        it('LINUXINSTALL-33: a version record that cannot be moved aside is still there afterwards', async () => {
            const pc = await installedTwo();
            server.publish(build('1.3.0'));
            const run = await pc.run({ FAKE_FAIL_MV: '.mabel-version' });
            expect(run.code).toBe(1);
            expect(run.err).toContain("couldn't move the old version record");
            expect(installed(pc)).toBe('1.2.3');
            expect(read(dataOf(pc), 'web/index.html').toString()).toContain('1.2.3');
        });

        it('LINUXINSTALL-33: a folder that cannot be made (a read-only parent) ends with "Nothing of Mabel was changed"', async () => {
            const pc = newPc(server);
            fs.chmodSync(pc.home, 0o555);
            server.publish(build('1.2.3'));
            const run = await pc.run();
            expect(run.code).toBe(1);
            expect(run.err).toContain('Nothing of Mabel was changed');
            expect(pc.calls().some(c => /stop|restart/.test(c))).toBe(false);
        });

        it('LINUXINSTALL-33: a restart mark that cannot be written puts the old install back', async () => {
            const pc = await installedTwo();
            fs.mkdirSync(path.join(dataOf(pc), '.restart-needed'));
            server.publish(build('1.3.0'));
            const run = await pc.run();
            expect(run.code).toBe(1);
            expect(run.err).toContain("couldn't write the restart mark");
            expect(installed(pc)).toBe('1.2.3');
            expect(active(pc)).toBe(true);
        });

        it('LINUXINSTALL-33: a new release that starts but does not answer is replaced by the old one, which is started again', async () => {
            const pc = await installedTwo();
            server.publish(
                build('1.3.0', { daemon: '// fake daemon 1.3.0 crashes\nprocess.exit(1)\n' }),
            );
            const run = await pc.run({ MABEL_WAIT_SECONDS: '1' });
            expect(run.code).toBe(1);
            expect(run.err).toContain("didn't answer within 1 seconds");
            expect(run.err).toContain('Mabel is running again');
            expect(installed(pc)).toBe('1.2.3');
            expect(read(dataOf(pc), 'mabel.mjs').toString()).toContain('fake daemon 1.2.3');
            expect(active(pc)).toBe(true);
            expect(leftovers(pc)).toEqual([]);
        });

        it('LINUXINSTALL-33: a changed unit whose restart fails puts the old unit back and starts Mabel again', async () => {
            const pc = await installedTwo();
            fs.writeFileSync(path.join(pc.home, '.local/bin/mabel'), read(REPO, 'deploy/mabel'), {
                mode: 0o755,
            });
            const oldUnit = read(unitOf(pc));
            server.publish(build('1.2.3'));
            write(path.join(pc.state, 'restart-fails-once'), '');
            const run = await pc.run();
            expect(run.code).toBe(1);
            expect(run.err).toContain('Mabel is running again');
            expect(read(unitOf(pc)).equals(oldUnit)).toBe(true);
            expect(active(pc)).toBe(true);
            expect(strays(pc)).toEqual([]);
        });

        it('LINUXINSTALL-26: a release whose unit sets the network switch outside its markers is refused before anything is stopped', async () => {
            const pc = await installedTwo();
            const before = pc.calls().length;
            const unmarked = read(REPO, 'deploy/mabel.service')
                .toString()
                .split('\n')
                .filter(line => !line.startsWith('# gaming-pc-only'))
                .join('\n');
            /* the tarball's unit and the tag's copy agree, so the release checks pass and only the installer can refuse */
            const built = build('1.3.0', {
                tree: folder => fs.writeFileSync(path.join(folder, 'mabel.service'), unmarked),
            });
            built.tagFiles.set('deploy/mabel.service', Buffer.from(unmarked));
            server.publish(built);
            const run = await pc.run();
            expect(run.code).toBe(1);
            expect(run.err).toContain("isn't one a desktop can use");
            expect(installed(pc)).toBe('1.2.3');
            expect(stopped(pc, before)).toBe(false);
            expect(read(unitOf(pc)).toString()).not.toContain('MABEL_NETWORK_ACCESS');
        });
    });

    it('LINUXINSTALL-36: an install by hand, with no version record, is said to be unchecked for age', async () => {
        const pc = await installedTwo();
        fs.rmSync(path.join(dataOf(pc), '.mabel-version'));
        server.publish(build('1.2.3'));
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        expect(run.out).toContain('no version record');
        expect(run.out).toContain("can't be told");
        /* a normal install says nothing of it */
        const third = await pc.run();
        expect(third.out).not.toContain('no version record');
    });

    it('LINUXINSTALL-28: with the user manager not answering, the installer itself changes nothing', async () => {
        const built = build(VERSION);
        const pc = newPc(server);
        write(path.join(pc.state, 'manager-down'), '');
        const node = path.join(tmp, 'handnode');
        write(path.join(node, 'bin/node'), '#!/bin/sh\necho v24.24.0\n', 0o755);
        const installer = path.join(built.dirs.stage, `mabel-${VERSION}/install-release.sh`);
        const run = await pc.run(
            {},
            [],
            `sh "${installer}" --node "${node}" --node-sha256 ${sha256('x')} < /dev/null\n`,
        );
        expect(run.code).toBe(1);
        expect(run.err).toContain("systemd's user manager didn't answer");
        expect(fs.readdirSync(pc.home)).toEqual([]);
    });

    it('LINUXINSTALL-28: after a failed daemon-reload, running the line again restarts Mabel and says what it did', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        write(path.join(pc.state, 'reload-fails'), '');
        const first = await pc.run();
        expect(first.code).toBe(1);
        expect(first.err).toContain('daemon-reload');
        fs.rmSync(path.join(pc.state, 'reload-fails'));
        const before = pc.calls().length;
        const again = await pc.run();
        expect(again.code, again.err).toBe(0);
        expect(pc.calls().slice(before)).toContain('--user restart mabel.service');
        expect(again.out).not.toContain('Nothing to change');
        expect(again.out).toContain('started Mabel');
        /* and now that it worked, the mark is gone: a third run changes nothing */
        const third = await pc.run();
        expect(third.out).toContain('Nothing to change');
    });

    it('LINUXINSTALL-28: a changed unit whose daemon-reload failed, with the service still running, is restarted by the next run', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        const unit = path.join(pc.home, '.config/systemd/user/mabel.service');
        fs.appendFileSync(unit, '# an edit\n');
        write(path.join(pc.state, 'reload-fails'), '');
        expect((await pc.run()).code).toBe(1);
        /* the old Mabel is still the one running: only a restart makes it the new one */
        expect(fs.existsSync(path.join(pc.state, 'active'))).toBe(true);
        fs.rmSync(path.join(pc.state, 'reload-fails'));
        const before = pc.calls().length;
        const again = await pc.run();
        expect(again.code, again.err).toBe(0);
        expect(pc.calls().slice(before)).toContain('--user restart mabel.service');
        expect(again.out).not.toContain('Nothing to change');
    });

    it('LINUXINSTALL-28: a restart that failed is tried again by the next run, though every file matches', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        write(path.join(pc.state, 'restart-fails'), '');
        const first = await pc.run();
        expect(first.code).toBe(1);
        expect(first.err).toContain("couldn't start Mabel");
        fs.rmSync(path.join(pc.state, 'restart-fails'));
        const before = pc.calls().length;
        const again = await pc.run();
        expect(again.code, again.err).toBe(0);
        expect(pc.calls().slice(before)).toContain('--user restart mabel.service');
        expect(again.out).not.toContain('Nothing to change');
    });

    it.each([
        ['web/ deleted', (data: string) => fs.rmSync(path.join(data, 'web'), { recursive: true })],
        [
            'one file of web/ deleted',
            (data: string) => fs.rmSync(path.join(data, 'web/assets/app.js')),
        ],
        ['a file of web/ changed', (data: string) => write(path.join(data, 'web/index.html'), 'x')],
        ['the daemon deleted', (data: string) => fs.rmSync(path.join(data, 'mabel.mjs'))],
        ['Node deleted', (data: string) => fs.rmSync(path.join(data, 'node/bin/node'))],
        [
            'Node replaced',
            (data: string) => write(path.join(data, 'node/bin/node'), '#!/bin/sh\n', 0o755),
        ],
        [
            'the version record deleted',
            (data: string) => fs.rmSync(path.join(data, '.mabel-version')),
        ],
    ])(
        'LINUXINSTALL-28: with %s, the next run puts it right and says so',
        async (_name, damage) => {
            server.publish(build(VERSION));
            const pc = newPc(server);
            expect((await pc.run()).code).toBe(0);
            damage(dataOf(pc));
            const before = pc.calls().length;
            const again = await pc.run();
            expect(again.code, again.err).toBe(0);
            expect(again.out).not.toContain('Nothing to change');
            expect(again.out).toMatch(/installed (Mabel|Node)/);
            expect(read(dataOf(pc), 'web/index.html').toString()).toContain(VERSION);
            expect(read(dataOf(pc), 'web/assets/app.js').toString()).toBe('app');
            expect(read(dataOf(pc), 'mabel.mjs').toString()).toContain(`fake daemon ${VERSION}`);
            expect(read(dataOf(pc), 'node/bin/node').toString()).toContain(NODE_VERSION);
            expect(installed(pc)).toBe(VERSION);
            expect(pc.calls().slice(before)).toContain('--user restart mabel.service');
        },
    );

    it('LINUXINSTALL-29: refuses to go back to an older release unless MABEL_VERSION names it', async () => {
        server.publish(build('2.0.0'));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        const before = listing(pc.home);
        const callsBefore = pc.calls().length;
        /* "latest" now points at 1.0.0 */
        server.publish(build('1.0.0'));
        const run = await pc.run();
        expect(run.code).toBe(1);
        expect(run.err).toContain('2.0.0 is installed');
        expect(run.err).toContain('older');
        expect(run.err).toContain('MABEL_VERSION=1.0.0');
        expect(installed(pc)).toBe('2.0.0');
        expect(listing(pc.home)).toEqual(before);
        expect(
            pc
                .calls()
                .slice(callsBefore)
                .some(c => /stop|restart/.test(c)),
        ).toBe(false);

        const asked = await pc.run({ MABEL_VERSION: '1.0.0' });
        expect(asked.code, asked.err).toBe(0);
        expect(asked.out).toContain('Going back from Mabel 2.0.0 to 1.0.0');
        expect(installed(pc)).toBe('1.0.0');
    });

    it('LINUXINSTALL-29: compares release numbers as numbers (1.10.0 is newer than 1.9.0), and installs a newer one', async () => {
        server.publish(build('1.10.0'));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        server.publish(build('1.9.0'));
        const older = await pc.run();
        expect(older.code).toBe(1);
        expect(installed(pc)).toBe('1.10.0');
        server.publish(build('1.11.0'));
        expect((await pc.run()).code).toBe(0);
        expect(installed(pc)).toBe('1.11.0');
    });

    it('LINUXINSTALL-30: an old statement with a manifest of the old key does not install when the tag holds a newer one', async () => {
        const newer = statementText(2, publicKeyText(releaseKey), '2027-06-01');
        server.publish(build(VERSION, { tagStatement: newer }));
        const pc = newPc(server);
        const run = await pc.run();
        expect(run.code).toBe(1);
        expect(run.err).toContain("older than the tag's serial 2");
        expect(run.err).toContain('Nothing was installed.');
        expect(fs.readdirSync(pc.home)).toEqual([]);
        expect(pc.calls()).toEqual(['--user show-environment']);
    });

    it('LINUXINSTALL-09: a link at the command or the unit is replaced, never written through', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        const victims = [path.join(tmp, 'victim-command'), path.join(tmp, 'victim-unit')];
        for (const victim of victims) write(victim, 'keep me');
        fs.mkdirSync(path.join(pc.home, '.local/bin'), { recursive: true });
        fs.mkdirSync(path.join(pc.home, '.config/systemd/user'), { recursive: true });
        fs.symlinkSync(victims[0], path.join(pc.home, '.local/bin/mabel'));
        fs.symlinkSync(victims[1], path.join(pc.home, '.config/systemd/user/mabel.service'));
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        for (const victim of victims) expect(read(victim).toString()).toBe('keep me');
        for (const mine of ['.local/bin/mabel', '.config/systemd/user/mabel.service'])
            expect(fs.lstatSync(path.join(pc.home, mine)).isFile()).toBe(true);
        expect(fs.statSync(path.join(pc.home, '.local/bin/mabel')).mode & 0o111).not.toBe(0);
    });
});

/* LINUXINSTALL-42 to 45: the console launchers in the download's bin/ (#1120) */
describe('the console launchers', () => {
    const dataOf = (pc: Pc): string => path.join(pc.home, '.local/share/mabel');
    const binOf = (pc: Pc, ...rest: string[]): string => path.join(pc.home, '.local/bin', ...rest);
    const names = LAUNCHERS.map(([, name]) => name);
    const first = names[0] ?? 'no-launcher';
    const second = names[1] ?? 'no-launcher';
    const recordLines = (pc: Pc): string[] =>
        fs
            .readFileSync(path.join(dataOf(pc), 'launchers.sha256'), 'utf8')
            .split('\n')
            .filter(Boolean)
            .sort();
    const lineOf = (name: string, text: Buffer | string): string => `${sha256(text)}  ${name}`;
    /* the installer inside an unpacked release, run by hand against an install that already has Node */
    const runIn = (pc: Pc, built: Built, extra: Record<string, string> = {}): Promise<Run> => {
        const sha = read(dataOf(pc), 'node/.mabel-node-sha256').toString().trim();
        const installer = path.join(built.dirs.stage, releaseFolder(built), 'install-release.sh');
        return pc.run(
            extra,
            [],
            `sh "${installer}" --node "${path.join(dataOf(pc), 'node')}" --node-sha256 ${sha} < /dev/null\n`,
        );
    };
    const releaseFolder = (built: Built): string => {
        const { version } = built;
        return `mabel-${version}`;
    };
    const stageBin = (built: Built, ...rest: string[]): string =>
        path.join(built.dirs.stage, releaseFolder(built), 'bin', ...rest);
    const changed = (): Record<string, string> => ({
        [first]: '#!/bin/sh\n# the next first\n',
        [second]: '#!/bin/sh\n# the next second\n',
    });

    it('LINUXINSTALL-42, 43, 44: puts every launcher the release packs beside the command, at mode 755, and records them', async () => {
        expect(names.length).toBeGreaterThan(5);
        server.publish(build(VERSION));
        const pc = newPc(server);
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        for (const [from, name] of LAUNCHERS) {
            expect(read(binOf(pc, name)).equals(read(REPO, from)), name).toBe(true);
            expect(fs.statSync(binOf(pc, name)).mode & 0o777, name).toBe(0o755);
        }
        expect(fs.readdirSync(binOf(pc)).sort()).toEqual(['mabel', ...names].sort());
        expect(recordLines(pc)).toEqual(
            LAUNCHERS.map(([from, name]) => lineOf(name, read(REPO, from))).sort(),
        );
    });

    it('LINUXINSTALL-43: a rerun writes nothing and says so', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        const files = [...names.map(n => binOf(pc, n)), path.join(dataOf(pc), 'launchers.sha256')];
        const before = files.map(f => fs.statSync(f).mtimeMs);
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        expect(run.out).toContain('Nothing to change');
        expect(run.out).toContain('the console launchers are in');
        expect(run.out).toContain('(already as it should be)');
        expect(files.map(f => fs.statSync(f).mtimeMs)).toEqual(before);
        expect(fs.readdirSync(binOf(pc)).sort()).toEqual(['mabel', ...names].sort());
    });

    it('LINUXINSTALL-44: an update replaces a launcher nobody changed, and keeps one the player changed with the new one beside it', async () => {
        server.publish(build('1.2.3'));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        const original = read(binOf(pc, first));
        fs.writeFileSync(binOf(pc, first), '#!/bin/sh\n# mine\n', { mode: 0o755 });
        const next = changed();
        server.publish(build('1.3.0', { launchers: next }));
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        expect(read(binOf(pc, first)).toString()).toBe('#!/bin/sh\n# mine\n');
        expect(read(binOf(pc, `${first}.new`)).toString()).toBe(next[first]);
        expect(fs.statSync(binOf(pc, `${first}.new`)).mode & 0o777).toBe(0o755);
        expect(read(binOf(pc, second)).toString()).toBe(next[second]);
        expect(fs.existsSync(binOf(pc, `${second}.new`))).toBe(false);
        expect(run.out).toContain(`${first}.new`);
        expect(run.out).toContain("isn't the one this installer put there");
        /* the record keeps what the install put in the changed one's place, and has the replaced one's new copy */
        expect(recordLines(pc)).toContain(lineOf(first, original));
        expect(recordLines(pc)).toContain(lineOf(second, next[second] ?? ''));
        /* a rerun leaves both as they are, and still says the player's file was kept */
        const again = await pc.run();
        expect(again.code, again.err).toBe(0);
        expect(read(binOf(pc, first)).toString()).toBe('#!/bin/sh\n# mine\n');
        expect(read(binOf(pc, `${first}.new`)).toString()).toBe(next[first]);
        expect(again.out).toContain(`${first}.new`);
    });

    it('LINUXINSTALL-44: a launcher already there that no install recorded is kept, not overwritten', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        write(binOf(pc, first), '#!/bin/sh\n# copied by hand\n', 0o755);
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        expect(read(binOf(pc, first)).toString()).toBe('#!/bin/sh\n# copied by hand\n');
        expect(fs.existsSync(binOf(pc, `${first}.new`))).toBe(true);
        expect(recordLines(pc).some(line => line.endsWith(`  ${first}`))).toBe(false);
        /* the release's copy beside it is recorded too (LINUXINSTALL-49), so the one line the hand copy lacks is made up */
        expect(recordLines(pc)).toHaveLength(names.length);
    });

    it('LINUXINSTALL-46: a launcher copied by hand that equals the release is taken over: recorded, nothing written, nothing beside it', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        const [firstFrom] = LAUNCHERS[0] ?? [];
        const text = read(REPO, firstFrom ?? 'missing');
        write(binOf(pc, first), text, 0o755);
        const before = fs.statSync(binOf(pc, first)).mtimeMs;
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        expect(fs.statSync(binOf(pc, first)).mtimeMs).toBe(before);
        expect(fs.existsSync(binOf(pc, `${first}.new`))).toBe(false);
        expect(recordLines(pc)).toContain(lineOf(first, text));
        expect(recordLines(pc)).toHaveLength(names.length);
        expect(run.out).not.toContain('kept your');
        /* a rerun changes nothing */
        const again = await pc.run();
        expect(again.out).toContain('Nothing to change');
    });

    it('LINUXINSTALL-47: a launcher name that is a link or not a plain file is left alone and named, with nothing beside it', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        const target = path.join(pc.home, 'elsewhere');
        const [firstFrom] = LAUNCHERS[0] ?? [];
        /* one link to a file equal to the release's, one to a different file, one a folder */
        write(target, read(REPO, firstFrom ?? 'missing'), 0o755);
        fs.mkdirSync(binOf(pc), { recursive: true });
        fs.symlinkSync(target, binOf(pc, first));
        const other = path.join(pc.home, 'other-target');
        write(other, 'mine\n', 0o755);
        fs.symlinkSync(other, binOf(pc, second));
        const third = names[2] ?? 'no-launcher';
        fs.mkdirSync(binOf(pc, third));
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        for (const name of [first, second]) {
            expect(fs.lstatSync(binOf(pc, name)).isSymbolicLink(), name).toBe(true);
            expect(fs.existsSync(binOf(pc, `${name}.new`)), name).toBe(false);
        }
        expect(read(target).equals(read(REPO, firstFrom ?? 'missing'))).toBe(true);
        expect(read(other).toString()).toBe('mine\n');
        expect(fs.statSync(binOf(pc, third)).isDirectory()).toBe(true);
        expect(fs.existsSync(binOf(pc, `${third}.new`))).toBe(false);
        expect(run.out).toContain(`left ${first} in`);
        expect(run.out).toContain('it is a link');
        expect(run.out).toContain(`left ${second} in`);
        expect(run.out).toContain(`left ${third} in`);
        expect(run.out).toContain('it is not a plain file');
        const recorded = recordLines(pc).map(l => l.split('  ')[1]);
        for (const name of [first, second, third]) expect(recorded).not.toContain(name);
    });

    it('LINUXINSTALL-43: an update that does not start puts the launchers and their record back', async () => {
        server.publish(build('1.2.3'));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        const oldRecord = recordLines(pc);
        const oldFirst = read(binOf(pc, first));
        write(path.join(pc.state, 'restart-fails-once'), '');
        server.publish(build('1.3.0', { launchers: changed() }));
        const run = await pc.run();
        expect(run.code).toBe(1);
        expect(run.err).toContain('The old install is put back');
        expect(read(binOf(pc, first)).equals(oldFirst)).toBe(true);
        expect(recordLines(pc)).toEqual(oldRecord);
        expect(fs.readdirSync(binOf(pc)).sort()).toEqual(['mabel', ...names].sort());
    });

    it('LINUXINSTALL-42, 43: a launcher added to the download is installed with no change to the script, and taken away again when the update is put back', async () => {
        server.publish(build('1.2.3'));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        const installer = read(LINUX, 'install-release.sh').toString();
        for (const name of names) expect(installer, name).not.toContain(name);
        const added = 'zz-launcher';
        const failing = build('1.3.0');
        write(stageBin(failing, added), '#!/bin/sh\n# added\n', 0o644);
        write(path.join(pc.state, 'restart-fails-once'), '');
        const failed = await runIn(pc, failing);
        expect(failed.code).toBe(1);
        expect(fs.existsSync(binOf(pc, added))).toBe(false);
        const fine = build('1.3.0');
        write(stageBin(fine, added), '#!/bin/sh\n# added\n', 0o644);
        const run = await runIn(pc, fine);
        expect(run.code, run.err).toBe(0);
        expect(read(binOf(pc, added)).toString()).toBe('#!/bin/sh\n# added\n');
        expect(fs.statSync(binOf(pc, added)).mode & 0o777).toBe(0o755);
        expect(recordLines(pc)).toContain(lineOf(added, '#!/bin/sh\n# added\n'));
    });

    it('LINUXINSTALL-45: the end says how to start a console game, before the Steam question and the page', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        const line = run.out.split('\n').find(l => l.includes('console game'));
        expect(line).toBeDefined();
        expect(line).toContain('docs/install-linux-manual.md');
        expect(run.out.indexOf('console game')).toBeLessThan(run.out.indexOf('FAKE install-open'));
        expect(run.out.trimEnd().endsWith('FAKE install-open ran')).toBe(true);
    });

    it('LINUXINSTALL-45: a release with no launcher says nothing of consoles and writes no record', async () => {
        server.publish(build('1.2.3'));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        fs.rmSync(path.join(dataOf(pc), 'launchers.sha256'));
        const bare = build('1.2.3');
        for (const name of names) fs.rmSync(stageBin(bare, name));
        const run = await runIn(pc, bare);
        expect(run.code, run.err).toBe(0);
        expect(run.out).not.toContain('console game');
        expect(fs.existsSync(path.join(dataOf(pc), 'launchers.sha256'))).toBe(false);
    });

    it("LINUXINSTALL-42: the check knows every launcher the release packs, and refuses one that isn't the tag's", () => {
        for (const name of names) {
            expect(classify(`bin/${name}`), name).toBe('tag');
            expect(STUB, name).toContain(`deploy/${name}`);
        }
        expect(classify('bin/not-a-launcher.sh')).toBeNull();
        const check = (built: Built) =>
            verifyRelease({
                ...built.dirs,
                rootText: built.rootText,
                tag: `v${VERSION}`,
                nowMs: NOW,
            });
        expect(() => check(build(VERSION, { launchers: { [first]: 'a' } }))).not.toThrow();
        const tampered = build(VERSION);
        write(stageBin(tampered, first), '#!/bin/sh\nevil\n');
        expect(() => check(tampered)).toThrow(`bin/${first} isn't the copy in the release's tag`);
    });

    it("LINUXINSTALL-42: a launcher the download holds and the release's tag doesn't is refused", () => {
        const extra = build(VERSION, {
            tree: folder => write(path.join(folder, 'bin/zz-mabel'), '#!/bin/sh\n', 0o755),
        });
        expect(() =>
            verifyRelease({
                ...extra.dirs,
                rootText: extra.rootText,
                tag: `v${VERSION}`,
                nowMs: NOW,
            }),
        ).toThrow("the release's tag has no copy of bin/zz-mabel");
    });

    it("LINUXINSTALL-48: a rerun leaves the player's own .back files and folders, and removes the installer's own leftovers of a killed run", async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        const dead = 2147480000;
        const mine = [
            `.launcher-${first}.new-${dead}`,
            `.${first}.back-${dead}`,
            `.mabel.back-${dead}`,
        ];
        for (const name of mine) write(binOf(pc, name), 'the installer\n');
        const theirs = [
            `${first}.back-${dead}`,
            `${first}.back-20261229`,
            `${first}.new.back-${dead}`,
            `mabel.back-${dead}`,
        ];
        for (const name of theirs) write(binOf(pc, name), 'my backup\n');
        write(binOf(pc, `my-${first}.back-${dead}`, 'inside'), 'my folder\n');
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        for (const name of mine) expect(fs.existsSync(binOf(pc, name)), name).toBe(false);
        for (const name of theirs)
            expect(read(binOf(pc, name)).toString(), name).toBe('my backup\n');
        expect(read(binOf(pc, `my-${first}.back-${dead}`, 'inside')).toString()).toBe(
            'my folder\n',
        );
    });

    it("LINUXINSTALL-48: a run that fails part way removes the copies it had made ready beside the player's files", async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        const last = [...names].sort().at(-1) ?? 'no-launcher';
        const run = await pc.run({ FAKE_FAIL_CP: `.launcher-${last}.new` });
        expect(run.code).toBe(1);
        expect(fs.readdirSync(binOf(pc)).filter(n => n.startsWith('.'))).toEqual([]);
    });

    it('LINUXINSTALL-49: a .new the install wrote is replaced by the next release; one the player edited is left, named and untouched', async () => {
        server.publish(build('1.2.3'));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        write(binOf(pc, first), '#!/bin/sh\n# mine\n', 0o755);
        const next = (n: number): Record<string, string> => ({
            [first]: `#!/bin/sh\n# release ${n}\n`,
        });
        server.publish(build('1.3.0', { launchers: next(3) }));
        expect((await pc.run()).code).toBe(0);
        expect(read(binOf(pc, `${first}.new`)).toString()).toBe(next(3)[first]);
        expect(recordLines(pc)).toContain(lineOf(`${first}.new`, next(3)[first] ?? ''));
        server.publish(build('1.4.0', { launchers: next(4) }));
        expect((await pc.run()).code).toBe(0);
        expect(read(binOf(pc, `${first}.new`)).toString()).toBe(next(4)[first]);
        expect(recordLines(pc)).toContain(lineOf(`${first}.new`, next(4)[first] ?? ''));
        write(binOf(pc, `${first}.new`), 'my merge, half done\n', 0o644);
        server.publish(build('1.5.0', { launchers: next(5) }));
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        expect(read(binOf(pc, `${first}.new`)).toString()).toBe('my merge, half done\n');
        expect(read(binOf(pc, first)).toString()).toBe('#!/bin/sh\n# mine\n');
        expect(run.out).toContain(`left ${first}.new in`);
    });

    it('LINUXINSTALL-49: a .new that is a link, a folder or a file no install wrote is left as it is and named, and the install goes on', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        write(binOf(pc, first), '#!/bin/sh\n# mine\n', 0o755);
        write(binOf(pc, second), '#!/bin/sh\n# mine too\n', 0o755);
        const folder = path.join(pc.home, 'a-folder');
        fs.mkdirSync(folder);
        fs.symlinkSync(folder, binOf(pc, `${first}.new`));
        write(binOf(pc, `${second}.new`), 'my merge\n', 0o644);
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        expect(run.err).not.toContain('disk full');
        expect(fs.lstatSync(binOf(pc, `${first}.new`)).isSymbolicLink()).toBe(true);
        expect(fs.readdirSync(folder)).toEqual([]);
        expect(read(binOf(pc, `${second}.new`)).toString()).toBe('my merge\n');
        expect(run.out).toContain(`left ${first}.new in`);
        expect(run.out).toContain(`left ${second}.new in`);
        const recorded = recordLines(pc).map(l => l.split('  ')[1]);
        expect(recorded).not.toContain(`${first}.new`);
        expect(recorded).not.toContain(`${second}.new`);
    });

    const programLauncher = '#!/bin/sh\nexec "$HOME/.local/bin/mabel" run -- /bin/sh "$@"\n';
    const closing = (run: Run): string =>
        run.out.split('\n').find(l => l.includes('console game')) ?? 'no such line';

    it("LINUXINSTALL-50: the closing line names a launcher that is in place and whose program is there, with its full path and the manual's address", async () => {
        server.publish(build(VERSION, { launchers: { [first]: programLauncher } }));
        const pc = newPc(server);
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        const line = closing(run);
        expect(line).toContain(`such as ${binOf(pc, first)} <game>`);
        expect(line).toContain(
            `https://github.com/mabelguide/mabelguide/blob/v${VERSION}/docs/install-linux-manual.md`,
        );
        expect(line).not.toMatch(/(^|\s)docs\//);
    });

    it('LINUXINSTALL-50: with no launcher whose program is there, it names none as ready and says what each needs', async () => {
        server.publish(build(VERSION));
        const plain = newPc(server);
        const run = await plain.run();
        expect(run.code, run.err).toBe(0);
        expect(closing(run)).not.toContain('such as');
        expect(closing(run)).toContain('needs');
        expect(closing(run)).toContain(
            `https://github.com/mabelguide/mabelguide/blob/v${VERSION}/docs/install-linux-manual.md`,
        );
    });

    it('LINUXINSTALL-50: a launcher this run left alone is never the example', async () => {
        server.publish(build(VERSION, { launchers: { [first]: programLauncher } }));
        const pc = newPc(server);
        write(binOf(pc, first), '#!/bin/sh\n# mine\n', 0o755);
        const left = await pc.run();
        expect(left.code, left.err).toBe(0);
        expect(closing(left)).not.toContain('such as');
    });

    it('LINUXINSTALL-51: when every launcher is a link the old record loses its lines', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        expect(recordLines(pc)).toHaveLength(names.length);
        for (const name of names) {
            const target = path.join(pc.home, `target-${name}`);
            write(target, read(binOf(pc, name)), 0o755);
            fs.rmSync(binOf(pc, name));
            fs.symlinkSync(target, binOf(pc, name));
        }
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        expect(recordLines(pc)).toEqual([]);
    });

    /* the uninstall line (UNINSTALL-13, 14), run for real beside a record the installer wrote; a Mac has no sha256sum */
    const uninstallLine = LINUX_UNINSTALL_COMMANDS.split('\n').find(l =>
        l.includes('launchers.sha256'),
    );
    const runUninstall = (pc: Pc): { out: string; err: string } => {
        const shim = path.join(pc.state, 'uninstall-shim');
        write(path.join(shim, 'sha256sum'), '#!/bin/sh\nexec shasum -a 256 "$@"\n', 0o755);
        const done = spawnSync('sh', ['-c', uninstallLine ?? 'false'], {
            env: { PATH: `${process.env.PATH ?? ''}:${shim}`, HOME: pc.home },
            encoding: 'utf8',
        });
        return { out: done.stdout, err: done.stderr };
    };

    it("UNINSTALL-14: after the record's own lines, the line names every launcher and .new still there, with a record the installer wrote", async () => {
        server.publish(build('1.2.3'));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        write(binOf(pc, first), '#!/bin/sh\n# mine\n', 0o755);
        server.publish(build('1.3.0', { launchers: changed() }));
        expect((await pc.run()).code).toBe(0);
        write(binOf(pc, `${first}.new`), 'my merge\n', 0o644);
        const target = path.join(pc.home, 'elsewhere');
        write(target, read(binOf(pc, second)), 0o755);
        fs.rmSync(binOf(pc, second));
        fs.symlinkSync(target, binOf(pc, second));
        expect((await pc.run()).code).toBe(0);
        const { out, err } = runUninstall(pc);
        expect(err).toBe('');
        for (const stays of [first, `${first}.new`, second])
            expect(out, stays).toContain(`left ~/.local/bin/${stays}`);
        expect(fs.readdirSync(binOf(pc)).sort()).toEqual(
            ['mabel', first, `${first}.new`, second].sort(),
        );
    });

    it('UNINSTALL-14: with no record at all (a hand install) it names what is there and prints no error', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        fs.rmSync(path.join(dataOf(pc), 'launchers.sha256'));
        const { out, err } = runUninstall(pc);
        expect(err).toBe('');
        for (const name of names) expect(out, name).toContain(`left ~/.local/bin/${name}`);
        expect(fs.readdirSync(binOf(pc)).sort()).toEqual(['mabel', ...names].sort());
    });

    it('UNINSTALL-13: with rm asking first (an alias) every launcher the record matches is still removed', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        /* a plain `rm <file>` here reads the record's next line, as `rm -i` reads the terminal, and removes nothing */
        const asking = path.join(pc.state, 'uninstall-shim');
        write(
            path.join(asking, 'rm'),
            '#!/bin/sh\nif [ "$1" = -f ]; then exec /bin/rm "$@"; fi\nread -r _ || true\nexit 0\n',
            0o755,
        );
        const shim = path.join(pc.state, 'uninstall-shim');
        write(path.join(shim, 'sha256sum'), '#!/bin/sh\nexec shasum -a 256 "$@"\n', 0o755);
        const done = spawnSync('sh', ['-c', uninstallLine ?? 'false'], {
            env: { PATH: `${shim}:${process.env.PATH ?? ''}`, HOME: pc.home },
            encoding: 'utf8',
        });
        expect(done.stderr).toBe('');
        expect(fs.readdirSync(binOf(pc))).toEqual(['mabel']);
    });

    it("LINUXINSTALL-53: the README and the manual give the install line, naming a release's tag, and send nobody to a site that denies it", () => {
        const line =
            /curl -fsSL https:\/\/raw\.githubusercontent\.com\/mabelguide\/mabelguide\/v\d+\.\d+\.\d+\/deploy\/linux\/install\.sh \| sh/;
        for (const file of ['README.md', 'docs/install-linux-manual.md']) {
            const text = read(REPO, file).toString();
            expect(text, file).toMatch(line);
            expect(text, file).not.toMatch(
                /site[^.]{0,60}one-line install|one-line install[^.]{0,80}site/,
            );
        }
        expect(read(REPO, 'README.md').toString()).toContain('one line installs it');
    });

    it('LINUXINSTALL-52: a launcher equal to the release but not executable is made executable and recorded', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        const [firstFrom] = LAUNCHERS[0] ?? [];
        const text = read(REPO, firstFrom ?? 'missing');
        write(binOf(pc, first), text, 0o644);
        fs.chmodSync(binOf(pc, first), 0o644);
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        expect(fs.statSync(binOf(pc, first)).mode & 0o777).toBe(0o755);
        expect(fs.existsSync(binOf(pc, `${first}.new`))).toBe(false);
        expect(recordLines(pc)).toContain(lineOf(first, text));
    });

    it('LINUXINSTALL-52: a folder where the record belongs stops the install before anything is written', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        fs.mkdirSync(path.join(dataOf(pc), 'launchers.sha256'), { recursive: true });
        const run = await pc.run();
        expect(run.code).toBe(1);
        expect(run.err).toContain('launchers.sha256 is a folder');
        expect(run.err).toContain('Nothing was changed');
        expect(fs.existsSync(binOf(pc, 'mabel'))).toBe(false);
    });

    it('LINUXINSTALL-52: a first install that does not answer does not say an old install is kept', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        write(path.join(pc.state, 'restart-fails'), '');
        const run = await pc.run();
        expect(run.code).toBe(1);
        expect(run.err.toLowerCase()).not.toContain('old install is kept');
    });

    it("LINUXINSTALL-52: a launcher kept as the player's is said not to be the one the installer put there, not to be one they changed", async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        write(binOf(pc, first), '#!/bin/sh\n# from an older release\n', 0o755);
        const kept = await pc.run();
        expect(kept.code, kept.err).toBe(0);
        expect(kept.out).toContain(`kept your ${first}`);
        expect(kept.out).toContain("isn't the one this installer put there");
        expect(kept.out).not.toContain('you changed');
    });
});

describe('the network switch', () => {
    it("LINUXINSTALL-26: the gaming PC's unit keeps its setting between markers, and the desktop's unit has no setting", async () => {
        const gaming = read(REPO, 'deploy/mabel.service').toString();
        expect(gaming).toContain('Environment=MABEL_NETWORK_ACCESS=always');
        expect(desktopUnit(gaming)).not.toContain('MABEL_NETWORK_ACCESS');
        expect(desktopUnit(gaming)).not.toContain('gaming-pc-only');
        expect(desktopUnit(gaming)).toContain('Environment=MABEL_PORT=4310');
        server.publish(build(VERSION));
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        const unit = read(pc.home, '.config/systemd/user/mabel.service').toString();
        expect(unit).not.toContain('MABEL_NETWORK_ACCESS');
        expect(unit).not.toContain('always');
    });

    it('LINUXINSTALL-37: the by-hand install steps never send a desktop to the unit as it is, with the switch on', () => {
        /* the by-hand steps moved from the README to docs/install-linux-manual.md (#313) */
        const readme = fs.readFileSync(path.join(REPO, 'docs/install-linux-manual.md'), 'utf8');
        const step = readme.slice(readme.indexOf('To start it at login'));
        const copy = step.slice(0, step.indexOf('5. Launch games'));
        expect(copy).toContain('# gaming-pc-only: begin');
        expect(copy).toContain('# gaming-pc-only: end');
        expect(copy).toContain('delete');
        expect(readme).not.toMatch(/as the `mabel.service` below does/);
    });

    it('STEAMENTRY-07: the entry is offered at the end where Steam is, added only on a yes, and a refusal never fails the install', async () => {
        server.publish(build(VERSION));
        const pc = newPc(server);
        const config = path.join(pc.home, '.local/share/Steam/userdata/7/config');
        fs.mkdirSync(config, { recursive: true });
        const list = path.join(config, 'shortcuts.vdf');
        const steam = {
            GS_STEAM_MINIBROWSER: '/bin/sh',
            GS_STEAM_EPIPHANY: '',
            GS_STEAM_OS_RELEASE: '/dev/null',
            GS_STEAM_PROC: path.join(pc.state, 'proc'),
            GS_STEAM_TTY: path.join(pc.state, 'tty'),
        };
        fs.mkdirSync(steam.GS_STEAM_PROC);
        const command = path.join(pc.home, '.local/share/mabel/gs-steam-entry');
        /* no terminal: how to add it later, and nothing written */
        const unasked = await pc.run(steam);
        expect(unasked.code, unasked.err).toBe(0);
        expect(unasked.out).toContain(`${command} shortcut add`);
        expect(fs.existsSync(list)).toBe(false);
        /* a list it can't read: said, left alone, and the install is still a good one */
        fs.writeFileSync(steam.GS_STEAM_TTY, 'y\n');
        fs.writeFileSync(list, 'not a list');
        const unreadable = await pc.run(steam);
        expect(unreadable.code, unreadable.err).toBe(0);
        expect(unreadable.out).toContain("Steam's list of games can't be read");
        expect(fs.readFileSync(list, 'utf8')).toBe('not a list');
        fs.rmSync(list);
        const asked = await pc.run(steam);
        expect(asked.code, asked.err).toBe(0);
        expect(asked.out).toContain('Added Mabel to Steam');
        expect(fs.readFileSync(list).includes(`"${command}"`)).toBe(true);
        expect(asked.out.trimEnd().endsWith('FAKE install-open ran')).toBe(true);
    });

    it('STEAMENTRY-07: Ctrl-C at the question ends the question, and the install goes on to its last step', async () => {
        /* a terminal's Ctrl-C reaches the installer and what it runs alike */
        server.publish(
            build(VERSION, { steamEntry: '#!/bin/sh\nkill -INT "$PPID"\nkill -INT $$\nsleep 5\n' }),
        );
        const run = await newPc(server).run();
        expect(run.code, run.err).toBe(0);
        expect(run.out).toContain("Mabel wasn't offered to Steam. It works without it.");
        expect(run.out.trimEnd().endsWith('FAKE install-open ran')).toBe(true);
    });

    it('LINUXINSTALL-26: with the switch off, the end of the install names it where the QR would be', async () => {
        server.publish(
            build(VERSION, {
                daemon: [
                    'if (process.argv[2] === "status") {',
                    '  console.log("  Open on this computer: http://localhost:4310/");',
                    '  console.log("  Other devices on the network can\'t connect: to let them, open Settings → Share with another device on this computer.");',
                    '}',
                    'if (process.argv[2] === "install-open") console.log("FAKE install-open ran");',
                ].join('\n'),
            }),
        );
        const pc = newPc(server);
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        expect(run.out).toContain('Let other devices on this network connect');
        expect(run.out).toContain('Settings');
        expect(run.out).not.toContain('\u2580');
        expect(run.out.trimEnd().endsWith('FAKE install-open ran')).toBe(true);
    });
});

/* ---- the verifier, on its own ------------------------------------------------------------------ */

describe('the choice of plugins (PLUGINS-27)', () => {
    const wantedOf = (pc: Pc): string =>
        path.join(pc.home, '.local/share/mabel/plugins-wanted.json');
    const choiceOf = (pc: Pc): { installId: string; ids: string[] } =>
        z
            .object({ installId: z.string(), ids: z.array(z.string()) })
            .parse(JSON.parse(fs.readFileSync(wantedOf(pc), 'utf8')));
    const withRelease = (): void => {
        server.publish(build(VERSION));
    };
    const restarts = (pc: Pc): number =>
        pc.calls().filter(c => c.endsWith('restart mabel.service')).length;

    it('PLUGINS-27: a plain first install records every plugin the release holds, with an id the daemon reads', async () => {
        withRelease();
        const pc = newPc(server);
        const run = await pc.run();
        expect(run.code, run.err).toBe(0);
        const choice = choiceOf(pc);
        expect(choice.ids).toEqual(INDEX_IDS);
        expect(choice.installId).toMatch(/^[A-Za-z0-9._-]{1,64}$/);
        expect(run.out).toContain('alpha-game, beta-game, gamma-game');
    });

    it('PLUGINS-27: --plugins names a list (spaced, or with =), none gives an empty one, a repeated id counts once', async () => {
        withRelease();
        const spaced = newPc(server);
        expect((await spaced.run({}, [], STUB, ['--plugins', 'beta-game,alpha-game'])).code).toBe(
            0,
        );
        expect(choiceOf(spaced).ids).toEqual(['beta-game', 'alpha-game']);
        fs.rmSync(spaced.home, { recursive: true, force: true });
        const equals = newPc(server);
        expect((await equals.run({}, [], STUB, ['--plugins=gamma-game,gamma-game'])).code).toBe(0);
        expect(choiceOf(equals).ids).toEqual(['gamma-game']);
        fs.rmSync(equals.home, { recursive: true, force: true });
        const none = newPc(server);
        const run = await none.run({}, [], STUB, ['--plugins', 'none']);
        expect(run.code, run.err).toBe(0);
        expect(choiceOf(none).ids).toEqual([]);
        expect(run.out).toContain('no plugins');
    });

    it('PLUGINS-27: MABEL_PLUGINS says the same, and the option beats it', async () => {
        withRelease();
        const env = newPc(server);
        expect((await env.run({ MABEL_PLUGINS: 'beta-game' })).code).toBe(0);
        expect(choiceOf(env).ids).toEqual(['beta-game']);
        fs.rmSync(env.home, { recursive: true, force: true });
        const both = newPc(server);
        expect(
            (await both.run({ MABEL_PLUGINS: 'beta-game' }, [], STUB, ['--plugins', 'none'])).code,
        ).toBe(0);
        expect(choiceOf(both).ids).toEqual([]);
    });

    it('PLUGINS-27: an id the release does not hold stops the install, naming the ids it holds, with nothing written', async () => {
        withRelease();
        const pc = newPc(server);
        const run = await pc.run({}, [], STUB, ['--plugins', 'alpha-game,missing-game']);
        expect(run.code).toBe(1);
        expect(run.err).toContain("this release doesn't hold a plugin called 'missing-game'");
        expect(run.err).toContain('The plugins it holds: alpha-game, beta-game, gamma-game.');
        expect(run.err).toContain('Nothing was installed.');
        expect(fs.readdirSync(pc.home)).toEqual([]);
        expect(restarts(pc)).toBe(0);
        /* it is refused before the release's tarball is asked for */
        expect(server.requests.some(r => r.includes(`mabel-${VERSION}.tar.gz`))).toBe(false);
    });

    it('PLUGINS-27: a list that is not ids, or none beside ids, is refused before any request', async () => {
        withRelease();
        const pc = newPc(server);
        const cases: [string, string][] = [
            ['Alpha-Game', "'Alpha-Game' isn't a plugin id"],
            ['alpha-game, beta-game', "' beta-game' isn't a plugin id"],
            ['alpha-game,', "'' isn't a plugin id"],
            ['none,alpha-game', "'none' can't be listed beside plugin ids"],
            ['../x', "'../x' isn't a plugin id"],
        ];
        for (const [list, said] of cases) {
            const run = await pc.run({}, [], STUB, ['--plugins', list]);
            expect(run.code, list).toBe(1);
            expect(run.err, list).toContain(said);
            expect(run.err).toContain('Nothing was installed.');
        }
        const empty = await pc.run({}, [], STUB, ['--plugins=']);
        expect(empty.code).toBe(1);
        expect(empty.err).toContain('--plugins needs a list of plugin ids separated by commas');
        const missing = await pc.run({}, [], STUB, ['--plugins']);
        expect(missing.code).toBe(1);
        expect(missing.err).toContain('--plugins needs a list');
        const other = await pc.run({}, [], STUB, ['--bogus']);
        expect(other.code).toBe(1);
        expect(other.err).toContain("doesn't know the option '--bogus'");
        expect(server.requests).toEqual([]);
        expect(fs.readdirSync(pc.home)).toEqual([]);
    });

    it('PLUGINS-27: the line run again with no option never writes "all" over an earlier choice', async () => {
        withRelease();
        const pc = newPc(server);
        expect((await pc.run({}, [], STUB, ['--plugins', 'beta-game'])).code).toBe(0);
        const before = fs.readFileSync(wantedOf(pc), 'utf8');
        const again = await pc.run();
        expect(again.code, again.err).toBe(0);
        expect(fs.readFileSync(wantedOf(pc), 'utf8')).toBe(before);
        expect(again.out).toContain('your plugin choice is kept');
        /* a choice of none is a choice too */
        fs.rmSync(pc.home, { recursive: true, force: true });
        const bare = newPc(server);
        expect((await bare.run({}, [], STUB, ['--plugins', 'none'])).code).toBe(0);
        expect((await bare.run()).code).toBe(0);
        expect(choiceOf(bare).ids).toEqual([]);
    });

    it('PLUGINS-27: an option given again writes a new installId and restarts Mabel so the choice is read', async () => {
        withRelease();
        const pc = newPc(server);
        expect((await pc.run({}, [], STUB, ['--plugins', 'beta-game'])).code).toBe(0);
        const first = choiceOf(pc);
        const before = restarts(pc);
        const again = await pc.run({}, [], STUB, ['--plugins', 'beta-game']);
        expect(again.code, again.err).toBe(0);
        const second = choiceOf(pc);
        expect(second.ids).toEqual(['beta-game']);
        expect(second.installId).not.toBe(first.installId);
        expect(restarts(pc)).toBe(before + 1);
    });

    it('PLUGINS-27: an install from before the choice existed gets no file from a plain run', async () => {
        withRelease();
        const pc = newPc(server);
        expect((await pc.run()).code).toBe(0);
        fs.rmSync(wantedOf(pc));
        const again = await pc.run();
        expect(again.code, again.err).toBe(0);
        expect(fs.existsSync(wantedOf(pc))).toBe(false);
    });

    const dataDirOf = (pc: Pc): string => path.join(pc.home, '.local/share/mabel');
    const stateLeft = (pc: Pc): string[] =>
        fs
            .readdirSync(dataDirOf(pc))
            .filter(n => n.startsWith('.new-') || n.startsWith('.old-') || n === '.restart-needed');
    const rawChoice = (pc: Pc): string => fs.readFileSync(wantedOf(pc), 'utf8');
    const installedWith = async (list: string): Promise<Pc> => {
        server.publish(build('1.2.3'));
        const pc = newPc(server);
        expect((await pc.run({}, [], STUB, ['--plugins', list])).code).toBe(0);
        return pc;
    };

    it.each([
        ['a copy that fails', { FAKE_FAIL_CP: 'quickjs.wasm' }, ''],
        ['a move that fails', { FAKE_FAIL_MV: '.new-*web' }, ''],
        ['a restart that fails', {}, 'restart-fails-once'],
    ])(
        'PLUGINS-86: %s on an update with a new choice leaves the old choice, and no restart mark',
        async (_name, env, flag) => {
            const pc = await installedWith('beta-game');
            const before = rawChoice(pc);
            server.publish(build('1.3.0'));
            if (flag) write(path.join(pc.state, flag), '');
            const run = await pc.run(env, [], STUB, ['--plugins', 'none']);
            expect(run.code).toBe(1);
            expect(rawChoice(pc)).toBe(before);
            expect(stateLeft(pc)).toEqual([]);
            expect(run.out).not.toContain('recorded');
            /* and what it left is the old install, whose choice the next run still keeps */
            const again = await pc.run({}, [], STUB, []);
            expect(again.code, again.err).toBe(0);
            expect(choiceOf(pc).ids).toEqual(['beta-game']);
        },
    );

    it('PLUGINS-86: a restart that fails after only a new choice (nothing else changed) puts the old choice back', async () => {
        const pc = await installedWith('beta-game');
        const before = rawChoice(pc);
        write(path.join(pc.state, 'restart-fails-once'), '');
        const run = await pc.run({}, [], STUB, ['--plugins', 'none']);
        expect(run.code).toBe(1);
        expect(run.err).toContain('The old install is put back');
        expect(rawChoice(pc)).toBe(before);
        expect(stateLeft(pc)).toEqual([]);
    });

    it.each([
        ['a copy that fails', { FAKE_FAIL_CP: 'quickjs.wasm' }],
        ['a move that fails', { FAKE_FAIL_MV: '.new-*web' }],
    ])('PLUGINS-86: on a first install, %s leaves no choice behind', async (_name, env) => {
        withRelease();
        const pc = newPc(server);
        const run = await pc.run(env);
        expect(run.code).toBe(1);
        expect(fs.existsSync(wantedOf(pc))).toBe(false);
        expect(stateLeft(pc)).toEqual([]);
    });

    it('PLUGINS-87: a folder, or a link to one, at plugins-wanted.json stops the install before anything is written', async () => {
        withRelease();
        const pc = newPc(server);
        expect((await pc.run({}, [], STUB, ['--plugins', 'beta-game'])).code).toBe(0);
        const wanted = wantedOf(pc);
        for (const how of ['folder', 'link']) {
            fs.rmSync(wanted, { recursive: true, force: true });
            const target = path.join(pc.home, 'elsewhere');
            if (how === 'folder') fs.mkdirSync(wanted);
            else {
                fs.mkdirSync(target, { recursive: true });
                fs.symlinkSync(target, wanted);
            }
            const run = await pc.run({}, [], STUB, ['--plugins', 'none']);
            expect(run.code, how).toBe(1);
            expect(run.err, how).toContain(`${wanted} is a folder`);
            expect(run.err, how).toContain('Nothing was changed');
            expect(run.out, how).not.toContain('recorded');
            expect(fs.readdirSync(wanted), how).toEqual([]);
            expect(stateLeft(pc), how).toEqual([]);
        }
    });

    it.each([
        ['folder', 'a folder'],
        ['link', 'a link to a folder'],
    ])(
        'PLUGINS-87: a plain run (no choice) with %s at plugins-wanted.json stops too, and does not say the choice is kept',
        async (how, _said) => {
            withRelease();
            const pc = newPc(server);
            expect((await pc.run({}, [], STUB, ['--plugins', 'beta-game'])).code).toBe(0);
            const wanted = wantedOf(pc);
            fs.rmSync(wanted);
            const target = path.join(pc.home, 'elsewhere');
            if (how === 'folder') fs.mkdirSync(wanted);
            else {
                fs.mkdirSync(target, { recursive: true });
                fs.symlinkSync(target, wanted);
            }
            const run = await pc.run();
            expect(run.code, run.out).toBe(1);
            expect(run.err).toContain(`${wanted} is a folder`);
            expect(run.err).toContain('Nothing was changed');
            expect(run.out).not.toContain('your plugin choice is kept');
            expect(stateLeft(pc)).toEqual([]);
        },
    );

    it('PLUGINS-87: "Nothing was changed" is true on a home with no install: the folder is refused before the data folder is touched', async () => {
        withRelease();
        const pc = newPc(server);
        fs.mkdirSync(path.join(dataDirOf(pc), 'plugins-wanted.json'), { recursive: true });
        const before = listing(pc.home);
        const run = await pc.run({}, [], STUB, ['--plugins', 'none']);
        expect(run.code).toBe(1);
        expect(run.err).toContain('Nothing was changed');
        expect(listing(pc.home)).toEqual(before);
        const plain = await pc.run();
        expect(plain.code).toBe(1);
        expect(listing(pc.home)).toEqual(before);
    });

    it('LINUXINSTALL-41: a link to a file at plugins-wanted.json is never replaced by a plain file: a choice is refused, a plain run leaves it', async () => {
        withRelease();
        const pc = newPc(server);
        expect((await pc.run({}, [], STUB, ['--plugins', 'beta-game'])).code).toBe(0);
        const wanted = wantedOf(pc);
        const target = path.join(pc.home, 'dotfiles-choice.json');
        fs.renameSync(wanted, target);
        fs.symlinkSync(target, wanted);
        const kept = fs.readFileSync(target, 'utf8');
        const before = listing(pc.home);
        const run = await pc.run({}, [], STUB, ['--plugins', 'none']);
        expect(run.code).toBe(1);
        expect(run.err).toContain(`${wanted} is a link`);
        expect(run.err).toContain('Nothing was changed');
        expect(fs.lstatSync(wanted).isSymbolicLink()).toBe(true);
        expect(fs.readFileSync(target, 'utf8')).toBe(kept);
        expect(stateLeft(pc)).toEqual([]);
        expect(listing(pc.home)).toEqual(before);
        /* with no choice to write the link stays, and its choice is kept */
        const plain = await pc.run();
        expect(plain.code, plain.err).toBe(0);
        expect(fs.lstatSync(wanted).isSymbolicLink()).toBe(true);
        expect(plain.out).toContain('your plugin choice is kept');
    });

    it.each([
        ['one the old daemon had recorded', '{"chosen":"old"}'],
        ['none (the old daemon had not run)', undefined],
    ])(
        'LINUXINSTALL-40: a put-back after the new daemon recorded its choice puts back %s, with the old plugins-wanted.json',
        async (_name, old) => {
            const pc = await installedWith('beta-game');
            const record = path.join(dataDirOf(pc), 'installed/installed.json');
            if (old !== undefined) write(record, old);
            const before = rawChoice(pc);
            /* the new daemon reads its choice into installed.json, then never answers */
            server.publish(
                build('1.3.0', {
                    daemon: [
                        'import fs from "node:fs";',
                        'if (process.argv[2] === "status") {',
                        `  fs.writeFileSync(process.env.HOME + "/.local/share/mabel/installed/installed.json", '{"chosen":"new"}');`,
                        '  process.exit(1);',
                        '}',
                        '',
                    ].join('\n'),
                }),
            );
            const run = await pc.run({ MABEL_WAIT_SECONDS: '1' }, [], STUB, ['--plugins', 'none']);
            expect(run.code).toBe(1);
            expect(run.err).toContain('The old install is put back');
            expect(rawChoice(pc)).toBe(before);
            expect(fs.existsSync(record) ? fs.readFileSync(record, 'utf8') : undefined).toBe(old);
            expect(stateLeft(pc)).toEqual([]);
        },
    );

    it('PLUGINS-88: the default "all" is marked byDefault, and a list or none the player gave is not', async () => {
        withRelease();
        const first = newPc(server);
        expect((await first.run()).code).toBe(0);
        expect(JSON.parse(rawChoice(first))).toMatchObject({ ids: INDEX_IDS, byDefault: true });
        const chosen = newPc(server);
        expect((await chosen.run({}, [], STUB, ['--plugins', 'beta-game'])).code).toBe(0);
        expect(rawChoice(chosen)).not.toContain('byDefault');
        const none = newPc(server);
        expect((await none.run({}, [], STUB, ['--plugins', 'none'])).code).toBe(0);
        expect(rawChoice(none)).not.toContain('byDefault');
    });

    /* what an earlier install left, with only the one named thing still in place: the default "all"
     * is written on none of them (each of the four conditions holds the line alone) */
    it.each([
        ['a version record', '.mabel-version', 'version'],
        ['the program file', 'mabel.mjs', 'program'],
        ['a recorded choice', 'plugins-wanted.json', 'choice'],
        ["the daemon's installed.json", 'installed/installed.json', 'daemon'],
    ])(
        'PLUGINS-88: %s alone stops the default "all" from being written',
        async (_name, keep, _id) => {
            withRelease();
            const pc = newPc(server);
            expect((await pc.run({}, [], STUB, ['--plugins', 'beta-game'])).code).toBe(0);
            const data = dataDirOf(pc);
            const kept = new Map<string, string>();
            for (const rel of ['.mabel-version', 'mabel.mjs', 'plugins-wanted.json'])
                kept.set(rel, fs.readFileSync(path.join(data, rel), 'utf8'));
            for (const rel of ['.mabel-version', 'mabel.mjs', 'plugins-wanted.json'])
                fs.rmSync(path.join(data, rel));
            fs.rmSync(path.join(data, 'installed'), { recursive: true, force: true });
            fs.mkdirSync(path.join(data, 'installed'));
            if (keep === 'installed/installed.json') write(path.join(data, keep), '{}');
            else write(path.join(data, keep), kept.get(keep) ?? '');
            const run = await pc.run();
            expect(run.code, run.err).toBe(0);
            /* the file is as it was left (the recorded choice), or still not there */
            const after = fs.existsSync(wantedOf(pc)) ? rawChoice(pc) : undefined;
            expect(after, keep).toBe(keep === 'plugins-wanted.json' ? kept.get(keep) : undefined);
        },
    );

    it("PLUGINS-89: a list or none says Mabel still loads the release's plugins and nothing installed is removed", async () => {
        withRelease();
        for (const list of ['none', 'beta-game']) {
            const pc = newPc(server);
            const run = await pc.run({}, [], STUB, ['--plugins', list]);
            expect(run.code, run.err).toBe(0);
            expect(run.out).toContain(
                'Mabel still loads every plugin that came with this release, and nothing already installed is removed',
            );
        }
        /* the default says nothing of it: it is what ships */
        const plain = newPc(server);
        const run = await plain.run();
        expect(run.out).not.toContain('still loads every plugin');
    });

    it('PLUGINS-90: MABEL_PLUGINS set to nothing is refused like --plugins=, before any request', async () => {
        withRelease();
        const pc = newPc(server);
        const run = await pc.run({ MABEL_PLUGINS: '' });
        expect(run.code).toBe(1);
        expect(run.err).toContain('--plugins needs a list of plugin ids separated by commas');
        expect(run.err).toContain('Nothing was installed.');
        expect(server.requests).toEqual([]);
        expect(fs.readdirSync(pc.home)).toEqual([]);
    });

    it('PLUGINS-27: the installer run by hand refuses a list that is not ids before it changes anything', async () => {
        withRelease();
        const pc = newPc(server);
        const node = path.join(tmp, 'by-hand-node');
        write(path.join(node, 'bin/node'), '#!/bin/sh\necho v0.0.0\n', 0o755);
        const run = await new Promise<Run>(resolve => {
            const child = spawn(
                '/bin/sh',
                [
                    path.join(LINUX, 'install-release.sh'),
                    '--node',
                    node,
                    '--node-sha256',
                    'ab',
                    '--plugins',
                    'Not An Id',
                ],
                { env: { PATH: pcTools([]), HOME: pc.home, FAKE_STATE: pc.state } },
            );
            let out = '';
            let err = '';
            child.stdout.on('data', (d: Buffer) => (out += d.toString()));
            child.stderr.on('data', (d: Buffer) => (err += d.toString()));
            child.on('close', code => resolve({ code, out, err }));
        });
        expect(run.code).toBe(1);
        expect(run.err).toContain("'Not An Id' isn't a plugin id");
        expect(fs.readdirSync(pc.home)).toEqual([]);
    });
});

const oldStatement = (notAfter: string): string =>
    JSON.stringify({ format: 1, serial: 1, releaseKey: publicKeyText(releaseKey), notAfter });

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
        [
            'an end date that is not a date',
            () => ({ statementText: oldStatement('2020-13-45') }),
            'has no end date',
        ],
        [
            'an end date no calendar has',
            () => ({ statementText: oldStatement('2027-02-31') }),
            'has no end date',
        ],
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

    it('LINUXINSTALL-20: accepts the Linux entry of a release made as the release tools make it', () => {
        const built = build(VERSION);
        expect(
            checkLinuxManifest({
                ...built.dirs,
                rootText: built.rootText,
                version: VERSION,
                nowMs: NOW,
            }).tarball,
        ).toMatchObject({ name: `mabel-${VERSION}.tar.gz` });
    });

    it.each([
        ['a release with no Linux entry', () => ({ noLinuxEntry: true }), /no such file|ENOENT/],
        [
            'an entry signed by another key',
            () => ({ linuxSignedBy: otherKey }),
            "isn't signed by the release key",
        ],
        [
            'an entry signed as the Windows manifest (the kinds don’t stand in for each other)',
            () => ({ linuxKind: 'manifest' as const }),
            'the signature does not verify',
        ],
        [
            'an entry for another version',
            () => ({ linuxEntry: (e: Record<string, unknown>) => ({ ...e, version: '1.2.4' }) }),
            'is for 1.2.4, not 1.2.3',
        ],
        [
            'another product',
            () => ({
                linuxEntry: (e: Record<string, unknown>) => ({
                    ...e,
                    product: 'mabel-windows-tester',
                }),
            }),
            'is not a Mabel Linux entry',
        ],
        [
            'a serial above the statement’s',
            () => ({ linuxEntry: (e: Record<string, unknown>) => ({ ...e, serial: 2 }) }),
            "isn't one the key statement (1) covers",
        ],
        [
            'a serial of 0',
            () => ({ linuxEntry: (e: Record<string, unknown>) => ({ ...e, serial: 0 }) }),
            "isn't one the key statement",
        ],
        [
            'a format that is not 1',
            () => ({ linuxEntry: (e: Record<string, unknown>) => ({ ...e, format: 2 }) }),
            'is not a Mabel Linux entry',
        ],
        [
            'a serial that is not a whole number',
            () => ({ linuxEntry: (e: Record<string, unknown>) => ({ ...e, serial: 1.5 }) }),
            "isn't one the key statement",
        ],
        [
            'a serial that is a string',
            () => ({ linuxEntry: (e: Record<string, unknown>) => ({ ...e, serial: '1' }) }),
            "isn't one the key statement",
        ],
        [
            'a size that is not a number',
            () => ({
                linuxEntry: (e: Record<string, unknown>) => ({
                    ...e,
                    tarball: { ...(e.tarball as object), size: '1' },
                }),
            }),
            "isn't the size",
        ],
        [
            'an entry over 64 KB',
            () => ({
                linuxEntry: (e: Record<string, unknown>) => ({ ...e, notes: 'x'.repeat(70000) }),
            }),
            'is over 65536 bytes',
        ],
        [
            'another tarball name',
            () => ({
                linuxEntry: (e: Record<string, unknown>) => ({
                    ...e,
                    tarball: { ...(e.tarball as object), name: 'mabel-9.9.9.tar.gz' },
                }),
            }),
            'names mabel-9.9.9.tar.gz',
        ],
        [
            'another address',
            () => ({
                linuxEntry: (e: Record<string, unknown>) => ({
                    ...e,
                    tarball: { ...(e.tarball as object), url: 'https://example.org/x.tar.gz' },
                }),
            }),
            "address isn't this release's",
        ],
        [
            'another size',
            () => ({
                linuxEntry: (e: Record<string, unknown>) => ({
                    ...e,
                    tarball: { ...(e.tarball as object), size: 1 },
                }),
            }),
            "isn't the size",
        ],
        [
            'another sha256',
            () => ({
                linuxEntry: (e: Record<string, unknown>) => ({
                    ...e,
                    tarball: { ...(e.tarball as object), sha256: 'a'.repeat(64) },
                }),
            }),
            'its sha256 differs',
        ],
    ] as Array<[string, () => Tamper, string | RegExp]>)(
        'LINUXINSTALL-20: refuses %s',
        (_name, tamper, message) => {
            const built = build(VERSION, tamper());
            expect(() => check(built)).toThrow(message);
        },
    );

    it('LINUXINSTALL-20: accepts an entry whose serial is below the statement’s (a renewed statement), and the very same', () => {
        const built = build(VERSION, {
            statementSerial: 2,
            linuxEntry: e => ({ ...e, serial: 1 }),
        });
        expect(() => check(built)).not.toThrow();
        expect(() =>
            check(build(VERSION, { statementSerial: 2, linuxEntry: e => ({ ...e, serial: 2 }) })),
        ).not.toThrow();
    });

    it('LINUXINSTALL-20: a signature file with a key id that is not 16 hex digits is refused without printing it', () => {
        const built = build(VERSION);
        const file = path.join(built.dirs.releaseDir, 'linux-manifest.json.sig');
        const evil = `\u001b[2Jevil`;
        write(file, JSON.stringify({ keyId: evil, signature: 'AAAA' }));
        let message = '';
        try {
            check(built);
        } catch (e) {
            message = String(e);
        }
        expect(message).toContain('malformed');
        expect(message).not.toContain(evil);
    });

    it('LINUXINSTALL-20: the checks that need nothing unpacked pass a good release and refuse a bad one', () => {
        const good = build(VERSION);
        expect(verifySigned({ ...good.dirs, rootText: good.rootText, tag, nowMs: NOW })).toEqual({
            version: VERSION,
        });
        const bad = build(VERSION, { linuxEntry: e => ({ ...e, version: '1.2.4' }) });
        expect(() =>
            verifySigned({ ...bad.dirs, rootText: bad.rootText, tag, nowMs: NOW }),
        ).toThrow('is for 1.2.4');
    });

    it('LINUXINSTALL-20: refuses a tarball changed after signing, of the same size or another', () => {
        const built = build(VERSION);
        const file = path.join(built.dirs.releaseDir, `mabel-${VERSION}.tar.gz`);
        const bytes = Buffer.from(built.downloads.get(`mabel-${VERSION}.tar.gz`)!);
        const flipped = Buffer.from(bytes);
        flipped[flipped.length >> 1] ^= 1;
        write(file, flipped);
        expect(() => check(built)).toThrow('its sha256 differs');
        write(file, Buffer.concat([bytes, Buffer.from('x')]));
        expect(() => check(built)).toThrow("isn't the size");
    });

    it('LINUXINSTALL-20: refuses an entry whose bytes changed after signing', () => {
        const built = build(VERSION);
        write(
            path.join(built.dirs.releaseDir, 'linux-manifest.json'),
            Buffer.concat([built.downloads.get('linux-manifest.json')!, Buffer.from(' ')]),
        );
        expect(() => check(built)).toThrow('the signature does not verify');
    });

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
            (f: string) => write(path.join(f, 'mabel.mjs'), 'evil'),
            "mabel.mjs isn't what the signed manifest says",
        ],
        [
            'a file added under web/',
            (f: string) => write(path.join(f, 'web/extra.js'), 'x'),
            "web/extra.js isn't in the signed manifest",
        ],
        [
            'a plugin folder added (the release holds none, PLUGINS-69)',
            (f: string) => write(path.join(f, 'plugins/n64/live.js'), 'x'),
            "plugins/n64/live.js is a file this release shouldn't hold",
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
            (f: string) => write(path.join(f, 'mabel.service'), '[Service]'),
            "mabel.service isn't the copy",
        ],
        [
            'the licence changed',
            (f: string) => write(path.join(f, 'LICENSE'), 'another licence'),
            "LICENSE isn't the copy in the release's tag",
        ],
        [
            'the third-party notices changed',
            (f: string) => write(path.join(f, 'THIRD_PARTY_NOTICES.md'), 'nothing here'),
            "THIRD_PARTY_NOTICES.md isn't the copy in the release's tag",
        ],
        [
            'the licence removed',
            (f: string) => fs.rmSync(path.join(f, 'LICENSE')),
            'is missing LICENSE',
        ],
        [
            'the command changed',
            (f: string) => write(path.join(f, 'bin/mabel'), '#!/bin/sh\nevil'),
            "bin/mabel isn't the copy",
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

    describe('LINUXINSTALL-30: the release key the tag holds', () => {
        const key = (): string => publicKeyText(releaseKey);
        const tagHolds = (serial: number, notAfter = '2027-06-01', who = key()) =>
            statementText(serial, who, notAfter);

        it('refuses a statement with a lower serial than the tag holds (a replaced key)', () => {
            const built = build(VERSION, { tagStatement: tagHolds(2) });
            expect(() => check(built)).toThrow(/serial 1\) is older than the tag's serial 2/);
        });

        it('refuses the same serial with other content, and accepts the same bytes', () => {
            expect(() =>
                check(
                    build(VERSION, {
                        tagStatement: tagHolds(1, '2027-06-01', publicKeyText(otherKey)),
                    }),
                ),
            ).toThrow(/same serial as the tag's, with other content/);
            expect(() =>
                check(build(VERSION, { tagStatement: tagHolds(1, '2027-07-01') })),
            ).toThrow(/same serial as the tag's, with other content/);
            expect(() => check(build(VERSION))).not.toThrow();
        });

        it('accepts a higher serial: a statement put on the latest release before the next tag', () => {
            expect(() =>
                check(build(VERSION, { statementSerial: 3, tagStatement: tagHolds(2) })),
            ).not.toThrow();
        });

        it("refuses a tag copy that is missing or unreadable, so the check can't be skipped", () => {
            const missing = build(VERSION);
            fs.rmSync(path.join(missing.dirs.rawDir, 'release-key.json'));
            expect(() => check(missing)).toThrow("the tag's release-key.json");
            const garbled = build(VERSION, { tagStatement: 'not json' });
            expect(() => check(garbled)).toThrow("the tag's release-key.json");
        });
    });

    it('LINUXINSTALL-07: refuses a tarball with a folder of another name or more than one', () => {
        const built = build(VERSION);
        fs.mkdirSync(path.join(built.dirs.stage, 'extra'));
        expect(() => check(built)).toThrow('not just mabel-1.2.3/');
    });

    it('LINUXINSTALL-07: files only Windows has, in the manifest, are ignored', () => {
        expect(() => check(build(VERSION))).not.toThrow();
    });

    it('LINUXINSTALL-16: knows every file the release list puts in the tarball', () => {
        for (const [, to] of RELEASE_FILES) {
            const rel = to === 'web' ? `${to}/x` : to;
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
            statement: 'mabel-release-key-v1',
            manifest: 'mabel-update-manifest-v1',
            linuxManifest: 'mabel-linux-manifest-v1',
        });
        /* both copies of the format hold the same kinds */
        expect(SIGNED_KINDS).toEqual(TOOL_KINDS);
        const entry = Buffer.from('{}');
        const linuxSig = signFile('linuxManifest', entry, releaseKey);
        expect(() =>
            verifyFile('linuxManifest', entry, linuxSig, publicKeyText(releaseKey)),
        ).not.toThrow();
        expect(() => verifyFile('manifest', entry, linuxSig, publicKeyText(releaseKey))).toThrow(
            /does not verify/,
        );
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
