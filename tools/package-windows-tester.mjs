#!/usr/bin/env node
/*
 * Packs the tester's Windows zip (docs/specs/windows.md, WINDOWS-11, 12) from a built tree
 * (`yarn build`): GameSlate.exe, made from Node for Windows at the version pinned in
 * deploy/windows/node.json (checked by sha256; tools/windows-exe.mjs, WINDOWS-27, 28), koffi's native file for reading emulators' memory (built from source by the koffi
 * release workflow, pinned in deploy/windows/koffi.json by sha256: docs/specs/windows-memory.md,
 * WINMEM-10), the daemon bundle and its WebAssembly, the web app, the licences (no plugin: the
 * first start adds them, docs/specs/plugins-separate.md, PLUGINS-69),
 * the launcher, the setup script and the tester's README, in release/GameSlate-<version>-windows.zip
 * with its .sha256. The build sits in `app/`, which an update replaces whole; the release
 * workflow signs a manifest of the zip (docs/specs/updates.md). The zip is written by hand (stored
 * or deflated entries, fixed times), so no zip tool is needed and the same tree gives the same zip.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { REMOVE_AFTER_EXIT } from './remove-after-exit.mjs';
import { readTarGzFile, seaBlob, seaExe } from './windows-exe.mjs';

/** What goes in the zip: repo-relative source → path inside `GameSlate-<version>/`. */
export const TESTER_FILES = [
    /* the build an update replaces whole (docs/specs/updates.md, UPDATES-16) */
    ['dist/gameslate.mjs', 'app/gameslate.mjs'],
    /* names a crash's frames (docs/specs/reports.md, REPORTS-22) */
    ['dist/gameslate.mjs.map', 'app/gameslate.mjs.map'],
    ['dist/quickjs.wasm', 'app/quickjs.wasm'],
    ['dist/webp_enc.wasm', 'app/webp_enc.wasm'],
    ['dist/webp_enc.LICENSE', 'app/webp_enc.LICENSE'],
    ['dist/THIRD_PARTY_LICENSES.txt', 'app/THIRD_PARTY_LICENSES.txt'],
    ['packages/web/dist', 'app/web'],
    /* the tray's icon, read from beside the bundle (docs/specs/windows-tray.md, TRAY-10) */
    ['deploy/windows/gameslate.ico', 'app/gameslate.ico'],
    /* outside app: an update never rewrites the launcher that is running it */
    ['deploy/windows/GameSlate.cmd', 'GameSlate.cmd'],
    ['deploy/windows/Setup-GameSlate.ps1', 'Setup-GameSlate.ps1'],
    /* runs the setup past PowerShell's policy for unsigned, downloaded scripts (WINDOWS-21) */
    ['deploy/windows/Setup-GameSlate.cmd', 'Setup-GameSlate.cmd'],
    /* kept as .md: a tracked .txt reads as someone else's guide (tests/tracked-documents.test.ts) */
    ['deploy/windows/README-tester.md', 'README-tester.txt'],
    /* in app too: an update replaces only app, and a 2.4.2 install's top folder keeps an MIT LICENSE
     * (LICENCE-04) */
    ['LICENSE', 'app/LICENSE'],
    ['PLUGIN-EXCEPTION.md', 'app/PLUGIN-EXCEPTION.md'],
    ['LICENSE', 'LICENSE'],
    ['PLUGIN-EXCEPTION.md', 'PLUGIN-EXCEPTION.md'],
    ['THIRD_PARTY_NOTICES.md', 'THIRD_PARTY_NOTICES.md'],
];

/** The files taken from Node's own zip, and where they go: node.exe becomes app/GameSlate.exe
 * (seaExe), its licence goes beside it. */
export const NODE_FILES = [['LICENSE', 'app/node.LICENSE']];

/** GameSlate.exe's own script, put in the exe (WINDOWS-27). */
export const SEA_MAIN = 'deploy/windows/sea-main.cjs';

/* Windows' own tools read these as text: cmd.exe misreads a batch file with bare LF endings */
const WINDOWS_TEXT = /\.(cmd|ps1|txt)$/i;

const NODE_MAJOR = 'v24';

const SHA256 = /^[0-9a-f]{64}$/;

/** The pin in deploy/windows/node.json, checked: the project's major, the win-x64 zip, a sha256,
 * and the same version's linux-x64 tarball, whose node makes GameSlate.exe's blob on Linux
 * (WINDOWS-28: the blob comes from the very Node the exe is made from). */
export function readNodePin(text) {
    const pin = JSON.parse(text);
    if (
        typeof pin.version !== 'string' ||
        !new RegExp(`^${NODE_MAJOR}\\.\\d+\\.\\d+$`).test(pin.version)
    )
        throw new Error(`node.json: version must be ${NODE_MAJOR}.x.y, not ${pin.version}`);
    if (pin.file !== `node-${pin.version}-win-x64.zip`)
        throw new Error(`node.json: file must be node-${pin.version}-win-x64.zip`);
    if (typeof pin.sha256 !== 'string' || !SHA256.test(pin.sha256))
        throw new Error('node.json: sha256 must be 64 lower-case hex digits');
    const linux = pin.linux ?? {};
    if (linux.file !== `node-${pin.version}-linux-x64.tar.gz`)
        throw new Error(`node.json: linux.file must be node-${pin.version}-linux-x64.tar.gz`);
    if (typeof linux.sha256 !== 'string' || !SHA256.test(linux.sha256))
        throw new Error('node.json: linux.sha256 must be 64 lower-case hex digits');
    return {
        version: pin.version,
        file: pin.file,
        sha256: pin.sha256,
        linux: { file: linux.file, sha256: linux.sha256 },
    };
}

export const nodeUrl = pin => `https://nodejs.org/dist/${pin.version}/${pin.file}`;

export const sha256Of = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

/** The pin in deploy/windows/koffi.json, checked: the koffi version node_modules has (yarn.lock's),
 * built by this repo's koffi release (tools/build-koffi.mjs), and a sha256. `rebuild` (2, 3, …)
 * names a later build of the same koffi, released as koffi-vX.Y.Z-N when the build itself
 * changed (WINMEM-13: node.exe delay-loaded). */
export function readKoffiPin(text, installedVersion) {
    const pin = JSON.parse(text);
    if (typeof pin.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(pin.version))
        throw new Error(`koffi.json: version must be x.y.z, not ${pin.version}`);
    if (pin.version !== installedVersion)
        throw new Error(
            `koffi.json pins koffi ${pin.version}, but yarn.lock installs ${installedVersion}: release koffi-v${installedVersion} and pin it`,
        );
    if (pin.rebuild !== undefined && !(Number.isInteger(pin.rebuild) && pin.rebuild >= 2))
        throw new Error(`koffi.json: rebuild must be a whole number from 2, not ${pin.rebuild}`);
    const release = pin.rebuild === undefined ? pin.version : `${pin.version}-${pin.rebuild}`;
    const file = `koffi-${release}-win32-x64.node`;
    if (pin.file !== file) throw new Error(`koffi.json: file must be ${file}`);
    if (typeof pin.sha256 !== 'string' || !SHA256.test(pin.sha256))
        throw new Error('koffi.json: sha256 must be 64 lower-case hex digits');
    return { version: pin.version, release, file, sha256: pin.sha256 };
}

/** Where the koffi release workflow publishes the file: this repo's own release, never npm's. */
export const koffiUrl = pin =>
    `https://github.com/Ryandev/gameslate/releases/download/koffi-v${pin.release}/${pin.file}`;

/* koffi's licence, and those of the Node-API headers compiled into it, as one file */
const KOFFI_LICENCES = [
    'LICENSE.txt',
    'vendor/node-addon-api/LICENSE.md',
    'vendor/node-api-headers/LICENSE',
];

/** The licence text that goes beside koffi.node, from the koffi yarn installed. */
export function koffiLicence(repoRoot) {
    const dir = path.join(repoRoot, 'node_modules', 'koffi');
    return Buffer.from(
        KOFFI_LICENCES.map(
            f => `== koffi/${f} ==\n\n${fs.readFileSync(path.join(dir, f), 'utf8').trim()}\n`,
        ).join('\n'),
        'utf8',
    );
}

/** Throws unless `bytes` hash to the pinned sha256. */
export function checkSha256(bytes, pin) {
    const got = sha256Of(bytes);
    if (got !== pin.sha256)
        throw new Error(`${pin.file} has sha256 ${got}, not the pinned ${pin.sha256}: refused`);
}

/** Text with Windows line endings. */
export const crlf = text => text.replace(/\r?\n/g, '\r\n');

/* 1980-01-01 00:00 in DOS time: the same tree gives the same zip */
const DOS_DATE = (0 << 9) | (1 << 5) | 1;

/** A zip of `entries` ({ name, data }), each deflated when that's smaller. */
export function zipEntries(entries) {
    const locals = [];
    const centrals = [];
    let offset = 0;
    for (const { name, data } of entries) {
        const nameBytes = Buffer.from(name, 'utf8');
        const deflated = zlib.deflateRawSync(data, { level: 9 });
        const stored = deflated.length >= data.length;
        const body = stored ? data : deflated;
        const crc = zlib.crc32(data);
        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0);
        local.writeUInt16LE(20, 4);
        local.writeUInt16LE(0x0800, 6); /* names are UTF-8 */
        local.writeUInt16LE(stored ? 0 : 8, 8);
        local.writeUInt16LE(0, 10);
        local.writeUInt16LE(DOS_DATE, 12);
        local.writeUInt32LE(crc, 14);
        local.writeUInt32LE(body.length, 18);
        local.writeUInt32LE(data.length, 22);
        local.writeUInt16LE(nameBytes.length, 26);
        local.writeUInt16LE(0, 28);
        const central = Buffer.alloc(46);
        central.writeUInt32LE(0x02014b50, 0);
        central.writeUInt16LE(20, 4);
        central.writeUInt16LE(20, 6);
        central.writeUInt16LE(0x0800, 8);
        central.writeUInt16LE(stored ? 0 : 8, 10);
        central.writeUInt16LE(0, 12);
        central.writeUInt16LE(DOS_DATE, 14);
        central.writeUInt32LE(crc, 16);
        central.writeUInt32LE(body.length, 20);
        central.writeUInt32LE(data.length, 24);
        central.writeUInt16LE(nameBytes.length, 28);
        central.writeUInt32LE(offset, 42);
        locals.push(local, nameBytes, body);
        centrals.push(central, nameBytes);
        offset += local.length + nameBytes.length + body.length;
    }
    const directory = Buffer.concat(centrals);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(entries.length, 8);
    end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(directory.length, 12);
    end.writeUInt32LE(offset, 16);
    if (entries.length > 0xffff || offset > 0xffffffff)
        throw new Error('too big for a zip without zip64');
    return Buffer.concat([...locals, directory, end]);
}

/** The files in a zip (no zip64), by name; each checked against its CRC. */
export function readZip(zip) {
    const endAt = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    if (endAt < 0) throw new Error('not a zip: no end of central directory');
    const count = zip.readUInt16LE(endAt + 10);
    let at = zip.readUInt32LE(endAt + 16);
    const files = new Map();
    for (let i = 0; i < count; i++) {
        if (zip.readUInt32LE(at) !== 0x02014b50) throw new Error('not a zip: bad central entry');
        const method = zip.readUInt16LE(at + 10);
        const crc = zip.readUInt32LE(at + 16);
        const size = zip.readUInt32LE(at + 20);
        const nameLength = zip.readUInt16LE(at + 28);
        const extra = zip.readUInt16LE(at + 30);
        const comment = zip.readUInt16LE(at + 32);
        const local = zip.readUInt32LE(at + 42);
        const name = zip.subarray(at + 46, at + 46 + nameLength).toString('utf8');
        at += 46 + nameLength + extra + comment;
        if (name.endsWith('/')) continue;
        const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
        const body = zip.subarray(start, start + size);
        if (method !== 0 && method !== 8)
            throw new Error(`${name}: compression ${method} not read`);
        const data = method === 0 ? Buffer.from(body) : zlib.inflateRawSync(body);
        if (zlib.crc32(data) !== crc) throw new Error(`${name}: CRC doesn't match`);
        files.set(name, data);
    }
    return files;
}

/* every file under `dir`, relative, `/`-separated, sorted */
function filesUnder(dir) {
    return fs
        .readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter(e => e.isFile())
        .map(e => path.relative(dir, path.join(e.parentPath, e.name)).split(path.sep).join('/'))
        .sort();
}

/** A file from Node's release zip; throws when it isn't there. */
export function nodeZipFile(node, from) {
    const base = node.pin.file.replace(/\.zip$/, '');
    const data = readZip(node.zip).get(`${base}/${from}`);
    if (data === undefined) throw new Error(`${node.pin.file} has no ${base}/${from}`);
    return data;
}

/** The plugin ids of the index this tree holds (the core's own list, SETTINGS-86). */
export function indexIds(repoRoot) {
    const index = JSON.parse(
        fs.readFileSync(
            path.join(repoRoot, 'packages/daemon/src/install/known-plugins.json'),
            'utf8',
        ),
    );
    return index.plugins.map(p => p.id);
}

/** The zip's own `plugins-wanted.json` (PLUGINS-85, 81): every id of the index it was built from,
 * marked as no choice of a player's. The same ids give the same file, so the zip stays reproducible. */
export function zipChoiceFile(ids) {
    const installId = `zip-${sha256Of(Buffer.from(ids.join(','))).slice(0, 16)}`;
    return Buffer.from(`${JSON.stringify({ installId, ids, fromZip: true }, null, 2)}\n`, 'utf8');
}

/** The zip's entries under `root/`: the built tree's files, then GameSlate.exe (`node.exe`, made
 * by gameSlateExe) and Node's licence,
 * then koffi's (its file, checked against its pin, and its licence), and the zip's own choice of
 * plugins, `pluginIds` (outside `app/`, PLUGINS-05). Throws naming every file the
 * build didn't make, or that Node's zip lacks. */
export function testerEntries(repoRoot, root, node, { koffi, pluginIds }) {
    const missing = TESTER_FILES.filter(([from]) => !fs.existsSync(path.join(repoRoot, from)));
    if (missing.length > 0)
        throw new Error(
            `not built: ${missing.map(([from]) => from).join(', ')} (run yarn build first)`,
        );
    const entries = [];
    for (const [from, to] of TESTER_FILES) {
        const source = path.join(repoRoot, from);
        const files = fs.statSync(source).isDirectory()
            ? filesUnder(source).map(rel => [path.join(source, rel), `${to}/${rel}`])
            : [[source, to]];
        for (const [file, name] of files) {
            const data = fs.readFileSync(file);
            entries.push({
                name: `${root}/${name}`,
                data:
                    from.startsWith('deploy/windows/') && WINDOWS_TEXT.test(to)
                        ? Buffer.from(crlf(data.toString('utf8')), 'utf8')
                        : data,
            });
        }
    }
    entries.push({ name: `${root}/app/GameSlate.exe`, data: node.exe });
    for (const [from, to] of NODE_FILES)
        entries.push({ name: `${root}/${to}`, data: nodeZipFile(node, from) });
    checkSha256(koffi.node, koffi.pin);
    /* beside the bundle: the daemon loads it from its own folder (WINMEM-09) */
    entries.push({ name: `${root}/app/koffi.node`, data: koffi.node });
    entries.push({ name: `${root}/app/koffi.LICENSE`, data: koffi.licence });
    entries.push({ name: `${root}/plugins-wanted.json`, data: zipChoiceFile(pluginIds) });
    return entries;
}

/* A pinned download: from the cache when it's there and matches the pin, else from `url` */
export async function pinnedDownload(pin, url, cacheDir) {
    const cached = path.join(cacheDir, pin.file);
    if (fs.existsSync(cached)) {
        const bytes = fs.readFileSync(cached);
        checkSha256(bytes, pin);
        return bytes;
    }
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    const bytes = Buffer.from(await res.arrayBuffer());
    checkSha256(bytes, pin);
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(cached, bytes);
    return bytes;
}

/** The pinned Node that runs on this machine, as bytes to write and run: the zip's own node.exe
 * on Windows, the same version's Linux tarball on Linux (WINDOWS-28). */
export async function hostNode(node, cacheDir, host = `${process.platform}-${process.arch}`) {
    if (host === 'win32-x64') return { name: 'node.exe', data: nodeZipFile(node, 'node.exe') };
    if (host !== 'linux-x64')
        throw new Error(`GameSlate.exe is made on Windows x64 or Linux x64, not ${host}`);
    const { version, linux } = node.pin;
    const tgz = await pinnedDownload(linux, nodeUrl({ version, file: linux.file }), cacheDir);
    const base = linux.file.replace(/\.tar\.gz$/, '');
    return { name: 'node', data: readTarGzFile(tgz, `${base}/bin/node`) };
}

/** GameSlate.exe (WINDOWS-27, 28): the zip's node.exe with a blob the same Node made from
 * sea-main.cjs, and GameSlate's version resource and icon. */
export async function gameSlateExe(repoRoot, node, version, { cacheDir, host }) {
    const builder = await hostNode(node, cacheDir, host);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-sea-node-'));
    try {
        const file = path.join(dir, builder.name);
        fs.writeFileSync(file, builder.data, { mode: 0o755 });
        const blob = seaBlob(file, path.join(repoRoot, SEA_MAIN));
        return seaExe(nodeZipFile(node, 'node.exe'), blob, {
            version,
            nodeVersion: node.pin.version,
            icon: fs.readFileSync(path.join(repoRoot, 'deploy/windows/gameslate.ico')),
        });
    } finally {
        fs.rmSync(dir, REMOVE_AFTER_EXIT);
    }
}

/** The pinned node.exe, from the release zip `yarn package:windows` cached, written to a folder
 * of its own: the runtime GameSlate.exe is made from, for a check that needs a plain Node. */
export function pinnedNodeExe(repoRoot) {
    const pin = readNodePin(
        fs.readFileSync(path.join(repoRoot, 'deploy/windows/node.json'), 'utf8'),
    );
    const zip = fs.readFileSync(path.join(repoRoot, 'release', 'cache', pin.file));
    checkSha256(zip, pin);
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-node-')), 'node.exe');
    fs.writeFileSync(file, nodeZipFile({ zip, pin }, 'node.exe'));
    return file;
}

async function main() {
    const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const { version } = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
    const pin = readNodePin(
        fs.readFileSync(path.join(repoRoot, 'deploy/windows/node.json'), 'utf8'),
    );
    const koffiPin = readKoffiPin(
        fs.readFileSync(path.join(repoRoot, 'deploy/windows/koffi.json'), 'utf8'),
        JSON.parse(fs.readFileSync(path.join(repoRoot, 'node_modules/koffi/package.json'), 'utf8'))
            .version,
    );
    const outDir = path.join(repoRoot, 'release');
    const cacheDir = path.join(outDir, 'cache');
    const nodeZip = await pinnedDownload(pin, nodeUrl(pin), cacheDir);
    const koffi = {
        pin: koffiPin,
        node: await pinnedDownload(koffiPin, koffiUrl(koffiPin), cacheDir),
        licence: koffiLicence(repoRoot),
    };
    const root = `GameSlate-${version}`;
    const node = { zip: nodeZip, pin };
    const exe = await gameSlateExe(repoRoot, node, version, { cacheDir });
    const zip = zipEntries(
        testerEntries(repoRoot, root, { ...node, exe }, { koffi, pluginIds: indexIds(repoRoot) }),
    );
    const name = `${root}-windows.zip`;
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, name), zip);
    const sha = sha256Of(zip);
    fs.writeFileSync(path.join(outDir, `${name}.sha256`), `${sha}  ${name}\n`);
    console.log(`release/${name} ${sha}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
