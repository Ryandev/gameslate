/*
 * A minimal streaming tar reader (ustar, pax and GNU long names), enough for GitHub's source
 * tarballs, so the SoH download needs no dependency or system tar. Member naming follows Python's
 * tarfile, which the original downloader used.
 */

const BLOCK_BYTES = 512;
const PAX_HEADER = 'x';
const PAX_GLOBAL = 'g';
const GNU_LONGNAME = 'L';
/* tarfile's REGULAR_TYPES; '\0' is the old-style regular file */
const FILE_TYPES = new Set(['0', '\0', '7']);
const GNU_TYPES = new Set(['L', 'K', 'S']);

export interface TarEntry {
    name: string;
    isFile: boolean;
    /** Reads the member's data; skipped automatically if not called before the next entry. */
    read: () => Promise<Buffer>;
}

class ByteReader {
    private chunks: Buffer[] = [];
    private buffered = 0;
    constructor(private readonly source: AsyncIterator<Buffer>) {}

    private async pull(): Promise<boolean> {
        const r = await this.source.next();
        if (r.done === true) return false;
        this.chunks.push(r.value);
        this.buffered += r.value.length;
        return true;
    }

    /** Exactly n bytes, or undefined at a clean end of stream. */
    async read(n: number): Promise<Buffer | undefined> {
        while (this.buffered < n) {
            if (!(await this.pull())) {
                if (this.buffered === 0) return undefined;
                throw new Error('tar stream truncated');
            }
        }
        const all = Buffer.concat(this.chunks);
        this.chunks = [all.subarray(n)];
        this.buffered -= n;
        return all.subarray(0, n);
    }

    async skip(n: number): Promise<void> {
        let left = n;
        while (left > 0) {
            const head = this.chunks[0];
            if (head === undefined) {
                if (!(await this.pull())) throw new Error('tar stream truncated');
                continue;
            }
            const take = Math.min(left, head.length);
            if (take === head.length) this.chunks.shift();
            else this.chunks[0] = head.subarray(take);
            this.buffered -= take;
            left -= take;
        }
    }
}

const padded = (size: number): number => Math.ceil(size / BLOCK_BYTES) * BLOCK_BYTES;

function cString(buf: Buffer, start: number, length: number): string {
    const field = buf.subarray(start, start + length);
    const nul = field.indexOf(0);
    return field.subarray(0, nul < 0 ? field.length : nul).toString('utf8');
}

/* Numeric fields are octal text, or big-endian base-256 when the high bit is set (GNU). */
function numeric(buf: Buffer, start: number, length: number): number {
    const first = buf[start] ?? 0;
    if (first & 0x80) {
        let value = first & 0x7f;
        for (let i = 1; i < length; i++) value = value * 256 + (buf[start + i] ?? 0);
        return value;
    }
    const text = cString(buf, start, length).trim();
    return text === '' ? 0 : parseInt(text, 8);
}

function checksumOk(header: Buffer): boolean {
    const stored = numeric(header, 148, 8);
    let sum = 0;
    for (let i = 0; i < BLOCK_BYTES; i++) sum += i >= 148 && i < 156 ? 0x20 : (header[i] ?? 0);
    return sum === stored;
}

/* Pax records are "<length> <key>=<value>\n", with length counting the whole record in bytes. */
function parsePax(data: Buffer, into: Map<string, string>): void {
    let pos = 0;
    while (pos < data.length) {
        const space = data.indexOf(0x20, pos);
        const length = parseInt(data.subarray(pos, space).toString('ascii'), 10);
        if (space < 0 || !(length > 0)) throw new Error('malformed pax header');
        const record = data.subarray(space + 1, pos + length - 1).toString('utf8');
        const eq = record.indexOf('=');
        into.set(record.slice(0, eq), record.slice(eq + 1));
        pos += length;
    }
}

interface Header {
    name: string;
    type: string;
    size: number;
}

function parseHeader(block: Buffer): Header {
    if (!checksumOk(block)) throw new Error('tar header checksum mismatch');
    const type = String.fromCharCode(block[156] ?? 0);
    const prefix = cString(block, 345, 155);
    let name = cString(block, 0, 100);
    if (prefix !== '' && !GNU_TYPES.has(type)) name = `${prefix}/${name}`;
    return { name, type, size: numeric(block, 124, 12) };
}

const META_TYPES = new Set([PAX_HEADER, PAX_GLOBAL, GNU_LONGNAME]);

/* Pax and GNU long-name headers describe the member that follows them. */
class PendingMeta {
    private readonly globalPax = new Map<string, string>();
    private pax: Map<string, string> | undefined;
    private longName: string | undefined;

    size(h: Header): number {
        const paxSize = this.pax?.get('size');
        return paxSize === undefined ? h.size : Number(paxSize);
    }

    absorb(h: Header, data: Buffer): void {
        if (h.type === PAX_GLOBAL) parsePax(data, this.globalPax);
        else if (h.type === PAX_HEADER) parsePax(data, (this.pax = new Map(this.globalPax)));
        else this.longName = cString(data, 0, data.length);
    }

    /** The member's name and kind; clears the pending headers. */
    take(h: Header): { name: string; isFile: boolean } {
        const name = this.pax?.get('path') ?? this.longName ?? h.name;
        this.pax = undefined;
        this.longName = undefined;
        const isDir = h.type === '5' || (h.type === '\0' && name.endsWith('/'));
        return {
            name: isDir ? name.replace(/\/+$/, '') : name,
            isFile: FILE_TYPES.has(h.type) && !isDir,
        };
    }
}

async function readData(reader: ByteReader, size: number): Promise<Buffer> {
    const data = await reader.read(padded(size));
    return (data ?? Buffer.alloc(0)).subarray(0, size);
}

/** Yields each member of a tar stream (directories included, as tarfile does). */
export async function* readTar(source: AsyncIterable<Buffer>): AsyncGenerator<TarEntry> {
    const reader = new ByteReader(source[Symbol.asyncIterator]());
    const meta = new PendingMeta();
    for (;;) {
        const block = await reader.read(BLOCK_BYTES);
        if (block === undefined || block.every(b => b === 0)) return;
        const h = parseHeader(block);
        const size = meta.size(h);
        if (META_TYPES.has(h.type)) {
            meta.absorb(h, await readData(reader, size));
            continue;
        }
        let consumed = false;
        yield {
            ...meta.take(h),
            read: () => {
                consumed = true;
                return readData(reader, size);
            },
        };
        if (!consumed) await reader.skip(padded(size));
    }
}
