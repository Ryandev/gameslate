/*
 * Finds the image, audio, archive, ROM and PDF files in a repo by their first bytes, whatever
 * they are called (TEMPLATE-16, #306, `.claude/rules/data-licensing.md`). The name-based scan
 * (`tests/tracked-documents.test.ts`) misses a picture saved as `notes.txt` or a ROM with no
 * extension; the bytes can't be renamed away.
 *
 * The same file is the core's `tools/tracked-binaries.mjs` and the plugin template's; the test
 * (`tests/tracked-binaries.test.ts`, `plugin/tracked-binaries.test.ts`) runs it over the repo.
 */
import fs from 'node:fs';
import path from 'node:path';

/* how many bytes decide a kind: the longest signature, and RIFF's form type at 8 to 12 */
export const HEAD_BYTES = 12;

/* `[kind, bytes at offset 0]`. GB and GBA have no reliable magic, so they are not here. */
const SIGNATURES = [
    ['png', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
    ['jpeg', [0xff, 0xd8, 0xff]],
    ['gif', [0x47, 0x49, 0x46, 0x38]],
    ['ico', [0x00, 0x00, 0x01, 0x00]],
    ['ogg', [0x4f, 0x67, 0x67, 0x53]],
    ['flac', [0x66, 0x4c, 0x61, 0x43]],
    ['mp3', [0x49, 0x44, 0x33]],
    /* an MP3 frame header with no ID3 tag: MPEG-1 and 2, layer III */
    ['mp3', [0xff, 0xfb]],
    ['mp3', [0xff, 0xf3]],
    ['mp3', [0xff, 0xf2]],
    ['zip', [0x50, 0x4b, 0x03, 0x04]],
    ['zip', [0x50, 0x4b, 0x05, 0x06]],
    ['7z', [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]],
    ['gzip', [0x1f, 0x8b]],
    ['rar', [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07]],
    ['pdf', [0x25, 0x50, 0x44, 0x46, 0x2d]],
    ['nes', [0x4e, 0x45, 0x53, 0x1a]],
    /* an N64 ROM: big-endian (.z64), byte-swapped (.v64) and little-endian (.n64) */
    ['n64-rom', [0x80, 0x37, 0x12, 0x40]],
    ['n64-rom', [0x37, 0x80, 0x40, 0x12]],
    ['n64-rom', [0x40, 0x12, 0x37, 0x80]],
];

const RIFF = [0x52, 0x49, 0x46, 0x46];
/* what a RIFF container holds, by its form type; any other form is still a RIFF media file */
const RIFF_FORMS = { WEBP: 'webp', WAVE: 'wav', 'AVI ': 'avi' };

/**
 * What our own tracked pictures are. By path, one comment each; a new entry says what the file is
 * and why it may be published.
 */
export const ALLOWED = [
    /* the iPhone's home-screen icon, drawn from our icon.svg by tools/ (SHELL-18) */
    /^packages\/web\/public\/apple-touch-icon\.png$/,
    /* the Windows installer's and tray's icon, drawn from icon.svg (TRAY-10) */
    /^deploy\/windows\/gameslate\.ico$/,
    /* approved screenshots of the app on made-up data (`yarn ui:demo`, tests/ui-baselines) */
    /^tests\/ui-baselines\/[^/]+\.png$/,
];

const startsWith = (head, bytes) => bytes.every((b, i) => head[i] === b);

/** The kind of file whose first bytes these are (`'png'`, `'wav'` …), or `undefined`. */
export function sniffBinary(head) {
    if (startsWith(head, RIFF)) {
        const form = Buffer.from(head.subarray(8, 12)).toString('latin1');
        return RIFF_FORMS[form] ?? 'riff';
    }
    return SIGNATURES.find(([, bytes]) => startsWith(head, bytes))?.[0];
}

function readHead(file) {
    let fd;
    try {
        fd = fs.openSync(file, 'r');
    } catch (error) {
        /* a tracked file deleted in the working tree adds nothing to publish; any other failure is real */
        if (error.code === 'ENOENT') return undefined;
        throw error;
    }
    try {
        const buffer = Buffer.alloc(HEAD_BYTES);
        const read = fs.readSync(fd, buffer, 0, HEAD_BYTES, 0);
        return buffer.subarray(0, read);
    } finally {
        fs.closeSync(fd);
    }
}

/**
 * The `{ path, kind }` of every file among `paths` (relative to `root`) whose bytes say image,
 * audio, archive, ROM or PDF and which the allowlist doesn't name. A path that isn't a regular
 * file (a link, a folder git lists as `name/`) is skipped.
 */
export function findBinaries(root, paths) {
    const found = [];
    for (const p of paths) {
        if (ALLOWED.some(allowed => allowed.test(p))) continue;
        const file = path.join(root, p);
        const stat = fs.lstatSync(file, { throwIfNoEntry: false });
        if (stat === undefined || !stat.isFile()) continue;
        const head = readHead(file);
        const kind = head === undefined ? undefined : sniffBinary(head);
        if (kind !== undefined) found.push({ path: p, kind });
    }
    return found;
}
