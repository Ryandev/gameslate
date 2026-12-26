/*
 * A tar.gz whose bytes depend only on the files' names, contents and whether each is executable
 * (docs/specs/linux-install.md, LINUXINSTALL-39): sorted names, owner 0/0 with no names, time 0,
 * mode 0755 for folders and executables and 0644 for the rest, and a gzip header with no time and a
 * fixed system byte. Written here, not by the machine's `tar`, because BSD tar (macOS) and GNU tar
 * (the release's runner) share no flags for it. Node built-ins only. The deflate stream is zlib's,
 * so two machines match when they run the same Node.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const BLOCK = 512;

/* a header field: `text` in `length` bytes, NUL-padded; throws when it can't fit */
function put(header, offset, length, text) {
    const bytes = Buffer.from(text, 'utf8');
    if (bytes.length > length) throw new Error(`${text} is too long for a tar header`);
    bytes.copy(header, offset);
}

const octal = (value, digits) => value.toString(8).padStart(digits - 1, '0');

/* a ustar name split into prefix and name, each within its field, at a '/' */
function splitName(name) {
    if (Buffer.byteLength(name) <= 100) return { prefix: '', rest: name };
    for (let i = name.length - 1; i > 0; i--) {
        if (name[i] !== '/') continue;
        const prefix = name.slice(0, i);
        const rest = name.slice(i + 1);
        if (Buffer.byteLength(prefix) <= 155 && Buffer.byteLength(rest) <= 100)
            return { prefix, rest };
    }
    throw new Error(`${name} is too long for a tar header`);
}

function header({ name, size, dir, executable }) {
    const h = Buffer.alloc(BLOCK);
    const { prefix, rest } = splitName(dir ? `${name}/` : name);
    put(h, 0, 100, rest);
    put(h, 100, 8, `${octal(dir || executable ? 0o755 : 0o644, 8)}\0`);
    put(h, 108, 8, `${octal(0, 8)}\0`);
    put(h, 116, 8, `${octal(0, 8)}\0`);
    put(h, 124, 12, `${octal(size, 12)}\0`);
    put(h, 136, 12, `${octal(0, 12)}\0`);
    h.fill(0x20, 148, 156);
    h[156] = (dir ? '5' : '0').charCodeAt(0);
    put(h, 257, 6, 'ustar\0');
    put(h, 263, 2, '00');
    put(h, 345, 155, prefix);
    let sum = 0;
    for (const byte of h) sum += byte;
    put(h, 148, 8, `${octal(sum, 7)}\0 `);
    return h;
}

/* every entry under `dir`, as slash paths relative to `base`; throws on a link or a special file */
function entriesUnder(base, rel, out) {
    for (const entry of fs.readdirSync(path.join(base, rel), { withFileTypes: true })) {
        const next = `${rel}/${entry.name}`;
        if (entry.isDirectory()) {
            out.push({ name: next, dir: true });
            entriesUnder(base, next, out);
        } else if (entry.isFile()) {
            out.push({ name: next, dir: false });
        } else {
            throw new Error(`${next} is a link or special file: a release holds none`);
        }
    }
    return out;
}

/** `folder` under `root` as a tar.gz, byte for byte the same wherever and whenever it is made. */
export function packReproducibleTarGz(root, folder) {
    const entries = entriesUnder(root, folder, [{ name: folder, dir: true }]).sort((a, b) =>
        Buffer.compare(Buffer.from(a.name), Buffer.from(b.name)),
    );
    const blocks = [];
    for (const entry of entries) {
        if (entry.dir) {
            blocks.push(header({ name: entry.name, size: 0, dir: true, executable: false }));
            continue;
        }
        const file = path.join(root, entry.name);
        const data = fs.readFileSync(file);
        const executable = (fs.statSync(file).mode & 0o111) !== 0;
        blocks.push(header({ name: entry.name, size: data.length, dir: false, executable }), data);
        blocks.push(Buffer.alloc((BLOCK - (data.length % BLOCK)) % BLOCK));
    }
    blocks.push(Buffer.alloc(BLOCK * 2));
    const gz = zlib.gzipSync(Buffer.concat(blocks), { level: 9 });
    /* a fixed gzip header: no time, "maximum compression", and the Unix system byte */
    gz.fill(0, 4, 8);
    gz[8] = 2;
    gz[9] = 3;
    return gz;
}
