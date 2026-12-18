#!/usr/bin/env node
/*
 * Packs the tester's Windows zip (docs/specs/windows.md, WINDOWS-11, 12) from a built tree
 * (`yarn build`): Node for Windows at the version pinned in deploy/windows/node.json (checked by
 * sha256), koffi's native file for reading emulators' memory (built from source by the koffi
 * release workflow, pinned in deploy/windows/koffi.json by sha256: docs/specs/windows-memory.md,
 * WINMEM-10), the daemon bundle and its WebAssembly, the web app, the pinned plugins, the licences,
 * the launcher, the setup script and the tester's README, in release/GameSlate-<version>-windows.zip
 * with its .sha256. The build sits in `app/`, which an update replaces whole; the release
 * workflow signs a manifest of the zip (docs/specs/updates.md). The zip is written by hand (stored
 * or deflated entries, fixed times), so no zip tool is needed and the same tree gives the same zip.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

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
    ['dist/plugins', 'app/plugins'],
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
    ['LICENSE', 'LICENSE'],
    ['THIRD_PARTY_NOTICES.md', 'THIRD_PARTY_NOTICES.md'],
];

/** The files taken from Node's own zip, and where they go. */
export const NODE_FILES = [
    ['node.exe', 'app/node/node.exe'],
    ['LICENSE', 'app/node/LICENSE'],
];

/* Windows' own tools read these as text: cmd.exe misreads a batch file with bare LF endings */
const WINDOWS_TEXT = /\.(cmd|ps1|txt)$/i;

const NODE_MAJOR = 'v24';

/** The pin in deploy/windows/node.json, checked: the project's major, the win-x64 zip, a sha256. */
export function readNodePin(text) {
    const pin = JSON.parse(text);
    if (
        typeof pin.version !== 'string' ||
        !new RegExp(`^${NODE_MAJOR}\\.\\d+\\.\\d+$`).test(pin.version)
    )
        throw new Error(`node.json: version must be ${NODE_MAJOR}.x.y, not ${pin.version}`);
    if (pin.file !== `node-${pin.version}-win-x64.zip`)
        throw new Error(`node.json: file must be node-${pin.version}-win-x64.zip`);
    if (typeof pin.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(pin.sha256))
        throw new Error('node.json: sha256 must be 64 lower-case hex digits');
    return { version: pin.version, file: pin.file, sha256: pin.sha256 };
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
    if (typeof pin.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(pin.sha256))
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

/** The zip's entries under `root/`: the built tree's files, then Node's, then koffi's (its file,
 * checked against its pin, and its licence). Throws naming every file the build didn't make,
 * or that Node's zip lacks. */
export function testerEntries(repoRoot, root, node, koffi) {
    const { zip: nodeZip, pin } = node;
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
    const inNode = readZip(nodeZip);
    const base = pin.file.replace(/\.zip$/, '');
    for (const [from, to] of NODE_FILES) {
        const data = inNode.get(`${base}/${from}`);
        if (data === undefined) throw new Error(`${pin.file} has no ${base}/${from}`);
        entries.push({ name: `${root}/${to}`, data });
    }
    checkSha256(koffi.node, koffi.pin);
    /* beside the bundle: the daemon loads it from its own folder (WINMEM-09) */
    entries.push({ name: `${root}/app/koffi.node`, data: koffi.node });
    entries.push({ name: `${root}/app/koffi.LICENSE`, data: koffi.licence });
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
    const zip = zipEntries(testerEntries(repoRoot, root, { zip: nodeZip, pin }, koffi));
    const name = `${root}-windows.zip`;
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, name), zip);
    const sha = sha256Of(zip);
    fs.writeFileSync(path.join(outDir, `${name}.sha256`), `${sha}  ${name}\n`);
    console.log(`release/${name} ${sha}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
