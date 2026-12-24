#!/usr/bin/env node
/*
 * Lists every file that could hold a game's artwork, audio, models or data, for a person to look at
 * (the `audit-copyright` skill). Files are judged by their first bytes, so a renamed one shows too.
 *
 *   node tools/copyright-sweep.mjs <repo>...        every file version on every ref of a clone
 *   node tools/copyright-sweep.mjs --dir <folder>   the files of an unpacked release
 *
 * It lists, it doesn't judge: our own icons show as well. Exits 0 with the list, 1 when it can't
 * read something, so a sweep that failed never looks like a clean one. Read-only.
 */
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const LARGE_TEXT_BYTES = 150_000;
const SNIFF_BYTES = 8000;
const MAX_OUTPUT_BYTES = 1024 ** 3;

/** First bytes (latin1) → what the file is. */
const MAGIC = [
    ['\x89PNG', 'png'],
    ['\xff\xd8\xff', 'jpg'],
    ['GIF8', 'gif'],
    ['OggS', 'ogg'],
    ['ID3', 'mp3'],
    ['fLaC', 'flac'],
    ['PK\x03\x04', 'zip'],
    ['\x1f\x8b', 'gzip'],
    ['7z\xbc\xaf', '7z'],
    ['%PDF', 'pdf'],
    ['glTF', 'glb'],
    ['IWAD', 'wad'],
    ['PWAD', 'wad'],
    ['PACK', 'pak'],
    ['Yaz0', 'yaz0'],
    ['Yay0', 'yay0'],
    ['MIO0', 'mio0'],
    ['RARC', 'rarc'],
    ['RVZ\x01', 'rvz'],
    ['PS-X EXE', 'psx-exe'],
    ['\x80\x37\x12\x40', 'n64-rom'],
    ['\x37\x80\x40\x12', 'n64-rom'],
    ['\x40\x12\x37\x80', 'n64-rom'],
    ['\x7fELF', 'elf'],
    ['MZ', 'exe'],
    ['\x00asm', 'wasm'],
    ['wOF2', 'font'],
    ['wOFF', 'font'],
    ['\x00\x01\x00\x00', 'font'],
];
const RIFF = { WEBP: 'webp', WAVE: 'wav' };
const NAMED =
    /\.(svg|csv|obj|mtl|z64|n64|v64|iso|bin|cue|gdi|chd|sav|gci|srm|state|txt|pdf|html?)$/i;
const BASE64_RUN = /[A-Za-z0-9+/]{1500,}={0,2}/;

/** What makes a file worth a look, or undefined for ordinary source text. */
export function reasonToLook(name, bytes) {
    const head = bytes.subarray(0, 12).toString('latin1');
    if (head.startsWith('RIFF')) return RIFF[head.slice(8, 12)] ?? 'riff';
    const magic = MAGIC.find(([start]) => head.startsWith(start));
    if (magic) return magic[1];
    if (bytes.subarray(0, SNIFF_BYTES).includes(0)) return 'binary';
    if (BASE64_RUN.test(bytes.toString('latin1'))) return 'base64 in text';
    if (NAMED.test(name)) return 'by name';
    return bytes.length > LARGE_TEXT_BYTES ? 'large text' : undefined;
}

/* a hook's GIT_* variables name the outer repo, not the one asked about */
const gitEnv = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
);
const git = (repo, args) =>
    execFileSync('git', ['-C', repo, ...args], {
        encoding: 'utf8',
        env: gitEnv,
        maxBuffer: MAX_OUTPUT_BYTES,
    });

/** Calls `visit(oid, type, bytes)` for each object, holding one at a time in memory. */
async function readObjects(repo, oids, visit) {
    const child = spawn('git', ['-C', repo, 'cat-file', '--batch'], {
        env: gitEnv,
        stdio: ['pipe', 'pipe', 'inherit'],
    });
    const closed = new Promise((resolve, reject) => {
        child.on('error', reject);
        child.on('close', resolve);
    });
    child.stdin.end(`${oids.join('\n')}\n`);
    let chunks = [];
    let held = 0;
    let header;
    for await (const chunk of child.stdout) {
        chunks.push(chunk);
        held += chunk.length;
        if (header && held <= header.size) continue;
        let buffer = Buffer.concat(chunks);
        for (;;) {
            if (!header) {
                const end = buffer.indexOf(10);
                if (end < 0) break;
                const [oid, type, size] = buffer.subarray(0, end).toString().split(' ');
                if (size === undefined) throw new Error(`${repo}: git can't read ${oid}: ${type}`);
                header = { oid, type, size: Number(size) };
                buffer = buffer.subarray(end + 1);
            }
            if (buffer.length <= header.size) break;
            visit(header.oid, header.type, buffer.subarray(0, header.size));
            buffer = buffer.subarray(header.size + 1);
            header = undefined;
        }
        chunks = [buffer];
        held = buffer.length;
    }
    const code = await closed;
    if (code !== 0) throw new Error(`${repo}: git cat-file exited ${code}`);
}

/** Every file version reachable from any ref, with whether the checked-out branch still has it. */
export async function sweepRepo(repo) {
    if (git(repo, ['rev-parse', '--is-shallow-repository']).trim() === 'true')
        throw new Error(`${repo} is a shallow clone: its history isn't all there`);
    const paths = new Map();
    for (const line of git(repo, ['rev-list', '--objects', '--all']).split('\n')) {
        const space = line.indexOf(' ');
        if (space > 0 && space < line.length - 1)
            paths.set(line.slice(0, space), line.slice(space + 1));
    }
    if (paths.size === 0) return { files: 0, hits: [] };
    const now = new Set(
        git(repo, ['ls-tree', '-r', 'HEAD'])
            .split('\n')
            .map(line => line.split(/\s/)[2]),
    );
    const hits = [];
    let files = 0;
    await readObjects(repo, [...paths.keys()], (oid, type, bytes) => {
        if (type !== 'blob') return;
        files++;
        const name = paths.get(oid);
        const why = reasonToLook(name, bytes);
        if (why)
            hits.push({
                name,
                why,
                size: bytes.length,
                where: now.has(oid) ? 'now' : 'history',
                oid,
            });
    });
    return { files, hits };
}

export function sweepFolder(folder) {
    const names = fs
        .readdirSync(folder, { recursive: true, withFileTypes: true })
        .filter(entry => entry.isFile())
        .map(entry => path.join(entry.parentPath, entry.name));
    if (names.length === 0) throw new Error(`${folder} holds no files`);
    const hits = names.flatMap(file => {
        const bytes = fs.readFileSync(file);
        const why = reasonToLook(file, bytes);
        const name = path.relative(folder, file);
        return why ? [{ name, why, size: bytes.length, where: 'now', oid: '' }] : [];
    });
    return { files: names.length, hits };
}

export function render(target, { files, hits }) {
    const sorted = hits.toSorted(
        (a, b) => a.why.localeCompare(b.why) || a.name.localeCompare(b.name),
    );
    return [
        `== ${target}: ${files} files read, ${hits.length} to look at`,
        ...sorted.map(h =>
            [h.why, h.where, h.size, h.name, h.oid.slice(0, 10)].join('\t').trimEnd(),
        ),
    ].join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const args = process.argv.slice(2);
    const isFolder = args[0] === '--dir';
    const targets = isFolder ? args.slice(1) : args;
    if (targets.length === 0) {
        console.error('usage: copyright-sweep.mjs <repo>... | --dir <folder>...');
        process.exit(1);
    }
    for (const target of targets)
        console.log(render(target, isFolder ? sweepFolder(target) : await sweepRepo(target)));
}
