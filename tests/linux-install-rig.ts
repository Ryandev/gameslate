import { spawn, execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import { type AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import jsQR from 'jsqr';
import { afterEach, beforeAll, beforeEach } from 'vitest';
import { RELEASE_FILES } from '../tools/package-release.mjs';
import { packReproducibleTarGz } from '../tools/reproducible-tar.mjs';
import { publicKeyText, signFile, statementText } from '../tools/update-signing.mjs';

/*
 * The one-step Linux install (docs/specs/linux-install.md): the real stub, verifier and installer
 * run in a temporary home folder against a fake release served from a local HTTP server on port
 * 0. `uname`, `systemctl`, `sysctl` and `sudo` on PATH are fakes that record their calls; the
 * keys are the test's own. No network, and nothing outside the temporary folder is touched.

 *
 * The set-up the linux-install*.test.ts files share. Importing it makes the keys, the temporary
 * folder and the release server for each test, and removes them after. In four files, run side by
 * side: one took four minutes and named no test until it ended, so a hang in it couldn't be placed.
 */

export const REPO = path.resolve(import.meta.dirname, '..');
export const LINUX = path.join(REPO, 'deploy/linux');
export const STUB = fs.readFileSync(path.join(LINUX, 'install.sh'), 'utf8');
export const VERSION = '1.2.3';
/* what installs an update (LINUXINSTALL-66 to 70): vouched for by the tarball's signed entry alone */
export const UPDATE_UNITS = ['mabel-update.service', 'mabel-update.path'];
/* the entry in Steam and its helper (docs/specs/steam-entry.md) */
const STEAM_ENTRY = ['gs-steam-entry', 'gs-steam-entry.mjs'];
/* the core's index of plugins, as the tag holds it: made-up ids, so no real plugin is named here */
/* the console launchers the release puts in bin/, read from the tool that packs it: [repo file, name] */
export const LAUNCHERS = RELEASE_FILES.filter(
    ([, to]) => to.startsWith('bin/') && to !== 'bin/mabel',
).map(([from, to]) => [from, to.slice('bin/'.length)] as const);
const INDEX_PATH = 'packages/daemon/src/install/known-plugins.json';
export const INDEX_IDS = ['alpha-game', 'beta-game', 'gamma-game'];
export const NODE_VERSION = 'v24.24.0';
const NODE_FILE = `node-${NODE_VERSION}-linux-x64.tar.gz`;
export const NOW = Date.parse('2026-12-23T12:00:00Z');
const ESC = String.fromCharCode(27);
export const ADDRESS = 'http://192.168.1.250:4310/';
export const sha256 = (bytes: Buffer | string): string =>
    crypto.createHash('sha256').update(bytes).digest('hex');
export const read = (...parts: string[]): Buffer => fs.readFileSync(path.join(...parts));
export const write = (file: string, text: string | Buffer, mode?: number): void => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text, mode === undefined ? {} : { mode });
};

const newKey = () => crypto.generateKeyPairSync('ed25519').privateKey;
export let rootKey: crypto.KeyObject;
export let releaseKey: crypto.KeyObject;
export let otherKey: crypto.KeyObject;
beforeAll(() => {
    rootKey = newKey();
    releaseKey = newKey();
    otherKey = newKey();
});

export let tmp = '';
beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-linux-install-'));
});
afterEach(() => {
    /* a test may leave read-only folders (a tarball's web/ at 0555): make them removable */
    execFileSync('chmod', ['-R', 'u+rwX', tmp]);
    fs.rmSync(tmp, { recursive: true, force: true });
});

/* ---- a fake release ---------------------------------------------------------------------- */

export interface Tamper {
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
    /** packed as the release's own tool packs it, which is what the updater opens */
    packedAsReleased?: boolean;
    /** other text for a console launcher, the same in the release and its tag */
    launchers?: Record<string, string>;
}

const launcherText = (from: string, name: string, tamper: Tamper): Buffer | string =>
    tamper.launchers?.[name] ?? read(REPO, from);

export interface Built {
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

export function build(version: string, changes: Tamper = {}): Built {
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
    /* Node: a script that says its version and runs this test's own Node. One tarball per test, so
     * every release built in it pins the same bytes (the fake nodejs.org serves one file). */
    if (tamper.newNode === true) nodeTarball = fakeNodeTarball(base, version);
    else nodeTarball ??= fakeNodeTarball(base);
    for (const unit of UPDATE_UNITS) fs.cpSync(path.join(LINUX, unit), path.join(folder, unit));
    const pin = `${NODE_VERSION} ${NODE_FILE} ${tamper.nodePinSha ?? sha256(nodeTarball)}\n`;
    write(path.join(folder, 'node-pin'), pin);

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
    const packed = () =>
        tamper.packedAsReleased === true
            ? packReproducibleTarGz(stage, `mabel-${version}`)
            : read(tarball);
    const tarballBytes = tamper.tarballBytes ?? packed();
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

    const rootText = `${JSON.stringify({ publicKey: publicKeyText(rootKey) })}\n`;
    const rawDir = path.join(base, 'raw');
    const tagFiles = new Map<string, Buffer>([
        ['deploy/linux/verify-release.mjs', read(LINUX, 'verify-release.mjs')],
        ['deploy/linux/install-release.sh', read(LINUX, 'install-release.sh')],
        ['deploy/linux/print-address.mjs', read(LINUX, 'print-address.mjs')],
        ['deploy/linux/node-pin', Buffer.from(pin)],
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
export const tarCalls = (pc: Pc): string[] => {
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
    'touch',
    'cp',
    'mv',
    'flock',
    'timeout',
    'rmdir',
    'ln',
    'chmod',
    'basename',
    'dirname',
    'readlink',
    'gzip',
    'find',
    'sort',
    'sed',
    'tail',
];

/* FAKE_KILL_AT=<n>: the installer is killed at the n-th moment just before or just after a call to one of
 * the tools below, as a power cut would stop it there (LINUXINSTALL-54). `rm` isn't one of them: the moment
 * after it is the moment before the next of these. */
const KILL_AT = [
    'if [ -n "${FAKE_KILL_AT:-}" ]; then',
    '  step=0; [ ! -f "$FAKE_STATE/steps" ] || read -r step < "$FAKE_STATE/steps"',
    '  step=$((step + 1)); echo "$step" > "$FAKE_STATE/steps"',
    '  if [ "$step" = "$FAKE_KILL_AT" ]; then kill -KILL "$PPID"; exit 1; fi',
    'fi',
].join('\n');
const counted = (found: string): string =>
    `${KILL_AT}\n"${found}" "$@"\nresult=$?\n${KILL_AT}\nexit "$result"`;

type Fake = (name: string, body: string) => void;
/* macOS's mv has no -T: perl's rename does the same, in its place or not at all */
function realMove(fake: Fake, tool: string, at: { bin: string; found: string }): string {
    const { bin, found } = at;
    if (tool !== 'mv' || process.platform !== 'darwin') return found;
    fake(
        'mac-mv',
        `if [ "$1" = -fT ]; then shift; exec /usr/bin/perl -e 'rename($ARGV[0], $ARGV[1]) or exit 1' "$@"; fi\nexec "${found}" "$@"`,
    );
    return path.join(bin, 'mac-mv');
}
function fakeDisk(fake: Fake, pc: { bin: string; flock: boolean }): void {
    /* the disk isn't really flushed (a whole file system's worth, for every install): only recorded,
     * with what was there at that moment */
    fake(
        'sync',
        [
            'data="$HOME/.local/share/mabel"',
            'if [ -f "$data/.swap/mark" ]; then mark="with the mark"; else mark="no mark"; fi',
            'version=none; [ ! -f "$data/.mabel-version" ] || read -r version < "$data/.mabel-version"',
            'if [ -f "$FAKE_STATE/active" ]; then mabel=running; else mabel=stopped; fi',
            'echo "$mark, $version in place, Mabel $mabel" >> "$FAKE_STATE/syncs"',
            /* the test's own lines, with $mark and $version as they are at that moment */
            '[ ! -f "$FAKE_STATE/on-sync" ] || . "$FAKE_STATE/on-sync"',
            KILL_AT,
            'exit 0',
        ].join('\n'),
    );
    if (!fs.existsSync(path.join(pc.bin, 'timeout')))
        fake('timeout', `shift 2; exec /usr/bin/perl -e 'alarm shift; exec @ARGV' -- "$@"`);
    /* macOS has no flock: perl takes the same lock on the descriptor it is handed */
    if (pc.flock && !fs.existsSync(path.join(pc.bin, 'flock')))
        fake(
            'flock',
            `exec /usr/bin/perl -e 'open(my $held, "<&=", $ARGV[1]) or exit 1; exit(flock($held, 6) ? 0 : 1)' -- "$@"`,
        );
}

export function pcTools(without: string[]): string {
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
                `pat="\${FAKE_FAIL_${tool.toUpperCase()}:-}"\n[ -z "$pat" ] || case "$*" in *$pat*) echo "${tool}: no space left on device" >&2; exit 1;; esac\n${counted(realMove(fake, tool, { bin, found }))}`,
            );
        else if (tool === 'mkdir') fake(tool, counted(found));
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
    /* with a clock of the test's own, a sleep moves that clock and takes no time */
    fake(
        'sleep',
        [
            'if [ -f "$FAKE_STATE/uptime" ]; then',
            '  read -r up < "$FAKE_STATE/uptime"; echo "$((up + ${FAKE_SLEEP_IS:-$1}))" > "$FAKE_STATE/uptime"',
            '  [ ! -f "$FAKE_STATE/on-sleep" ] || . "$FAKE_STATE/on-sleep"',
            '  exit 0',
            'fi',
            'exec /bin/sleep "$@"',
        ].join('\n'),
    );
    if (!without.includes('uname'))
        fake(
            'uname',
            'case "$1" in -m) echo "${FAKE_UNAME_M:-x86_64}";; *) echo "${FAKE_UNAME_S:-Linux}";; esac',
        );
    if (!without.includes('systemctl'))
        fake(
            'systemctl',
            [
                /* a question asked from a subshell, which is what a kill would stop: not a moment of the run */
                'if [ "$*" = "--user is-active mabel.service" ]; then',
                '  if [ -f "$FAKE_STATE/active" ]; then echo active; exit 0; else echo inactive; exit 3; fi',
                'fi',
                /* and so is how the service is doing: `service-state` holds the test's ActiveState, SubState
                 * and NRestarts, each on a line; without it, it runs or doesn't, and was never restarted */
                'case "$*" in "--user show -p "*State" --value"*|"--user show -p NRestarts"*)',
                '  if [ -f "$FAKE_STATE/service-state" ]; then sed -n "s/^$4=//p" "$FAKE_STATE/service-state"',
                '  elif [ "$4" = NRestarts ]; then echo 0',
                '  elif [ ! -f "$FAKE_STATE/active" ]; then echo inactive',
                '  elif [ "$4" = ActiveState ]; then echo active; else echo running; fi',
                '  exit 0 ;;',
                'esac',
                /* and so is the port the service is set to, when the test sets one */
                'case "$*" in "--user show -p Environment"*) [ ! -f "$FAKE_STATE/service-environment" ] || cat "$FAKE_STATE/service-environment"; exit 0 ;; esac',
                KILL_AT,
                'echo "$*" >> "$FAKE_STATE/calls"',
                /* on-stop, on-restart: the test's own lines, run as the service does either */
                'case "$*" in',
                '  "--user stop "*) [ ! -f "$FAKE_STATE/on-stop" ] || . "$FAKE_STATE/on-stop" ;;',
                '  "--user restart mabel.service") [ ! -f "$FAKE_STATE/on-restart" ] || . "$FAKE_STATE/on-restart" ;;',
                'esac',
                'case "$*" in',
                '  *mabel-update*) [ ! -f "$FAKE_STATE/updater-refused" ]; exit $? ;;',
                '  *show-environment*) [ ! -f "$FAKE_STATE/on-show" ] || . "$FAKE_STATE/on-show"; [ ! -f "$FAKE_STATE/manager-down" ]; exit $? ;;',
                '  *daemon-reload*) [ ! -f "$FAKE_STATE/reload-fails" ]; exit $? ;;',
                '  *is-active*) [ -f "$FAKE_STATE/active" ]; exit $? ;;',
                /* a restart that fails has stopped the service, as the real one does */
                '  *restart*) if [ -f "$FAKE_STATE/restart-fails" ]; then rm -f "$FAKE_STATE/active"; exit 1; fi; if [ -f "$FAKE_STATE/restart-fails-once" ]; then rm -f "$FAKE_STATE/restart-fails-once" "$FAKE_STATE/active"; exit 1; fi; touch "$FAKE_STATE/active" ;;',
                '  *restart*|*start*) [ ! -f "$FAKE_STATE/restart-fails" ] || exit 1; touch "$FAKE_STATE/active" ;;',
                /* int-on-stop: Ctrl-C reaches the installer while it waits for the stop */
                '  *stop*) [ ! -f "$FAKE_STATE/stop-fails" ] || exit 1; [ ! -f "$FAKE_STATE/stop-fails-down" ] || { rm -f "$FAKE_STATE/active"; exit 1; }; [ ! -f "$FAKE_STATE/int-on-stop" ] || kill -INT "$PPID"; rm -f "$FAKE_STATE/active" ;;',
                'esac',
                'result=$?',
                KILL_AT,
                'exit "$result"',
            ].join('\n'),
        );
    fakeDisk(fake, { bin, flock: !without.includes('flock') });
    /* a system setting is never changed: these only record that they were called */
    for (const name of ['sysctl', 'sudo', 'su', 'pkexec'])
        fake(name, 'echo "$0 $*" >> "$FAKE_STATE/forbidden"');
    return bin;
}

export interface Run {
    code: number | null;
    out: string;
    err: string;
}

export interface Pc {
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

export function newPc(server: Server): Pc {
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
export function listing(dir: string): string[] {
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
export function desktopUnit(unit: string): string {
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
export function tarEntry(name: string, kind: TarKind, body = '', linkname = ''): Buffer {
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
export const tarGz = (entries: Buffer[]): Buffer =>
    zlib.gzipSync(Buffer.concat([...entries, Buffer.alloc(1024)]));

/* the QR printed on `out`, decoded by the same library the phone-side reader uses */
export function decodeQr(out: string): string | null {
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

export let server: Server;
beforeEach(async () => {
    server = await serve();
});
afterEach(async () => {
    await server.close();
});
