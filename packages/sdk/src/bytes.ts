/*
 * Bytes read from game memory or an input file: the read methods packs need, on a plain
 * Uint8Array. Plugins run in a sandbox without Node, so they can't use Buffer; the method names
 * match Buffer's so decoders read the same either way. Reads past the end throw a RangeError,
 * as Buffer's do.
 */

/* Text is decoded this many bytes per call and the pieces joined: QuickJS copies the whole string
 * on every `+=`, so a byte at a time is quadratic (a 1 MB string took 147 s in the sandbox), and
 * one call per string would pass the sandbox's 65535-argument limit. */
const TEXT_CHUNK_BYTES = 8192;

export class Bytes {
    private readonly view: DataView;

    constructor(readonly data: Uint8Array) {
        this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    }

    /** A copy of `length` bytes from an ArrayBuffer (e.g. one returned by a capability call). */
    static fromArrayBuffer(buffer: ArrayBuffer): Bytes {
        return new Bytes(new Uint8Array(buffer));
    }

    get length(): number {
        return this.data.length;
    }

    /** A view of bytes [start, end), sharing memory, like Buffer.subarray. */
    subarray(start = 0, end = this.data.length): Bytes {
        return new Bytes(this.data.subarray(start, end));
    }

    readUInt8(offset = 0): number {
        return this.view.getUint8(offset);
    }
    readInt8(offset = 0): number {
        return this.view.getInt8(offset);
    }
    readUInt16LE(offset = 0): number {
        return this.view.getUint16(offset, true);
    }
    readUInt16BE(offset = 0): number {
        return this.view.getUint16(offset, false);
    }
    readInt16LE(offset = 0): number {
        return this.view.getInt16(offset, true);
    }
    readInt16BE(offset = 0): number {
        return this.view.getInt16(offset, false);
    }
    readUInt32LE(offset = 0): number {
        return this.view.getUint32(offset, true);
    }
    readUInt32BE(offset = 0): number {
        return this.view.getUint32(offset, false);
    }
    readInt32LE(offset = 0): number {
        return this.view.getInt32(offset, true);
    }
    readInt32BE(offset = 0): number {
        return this.view.getInt32(offset, false);
    }
    readFloatLE(offset = 0): number {
        return this.view.getFloat32(offset, true);
    }
    readFloatBE(offset = 0): number {
        return this.view.getFloat32(offset, false);
    }
    readDoubleLE(offset = 0): number {
        return this.view.getFloat64(offset, true);
    }
    readBigUInt64LE(offset = 0): bigint {
        return this.view.getBigUint64(offset, true);
    }
    readBigUInt64BE(offset = 0): bigint {
        return this.view.getBigUint64(offset, false);
    }
    readBigInt64LE(offset = 0): bigint {
        return this.view.getBigInt64(offset, true);
    }

    /** The first index of `byte` at or after `from`, or -1. */
    indexOf(byte: number, from = 0): number {
        return this.data.indexOf(byte, from);
    }

    /**
     * Text in bytes [start, end). `latin1` maps each byte to the same code point; `ascii` also
     * clears the high bit first, as Buffer does.
     */
    toString(encoding: 'latin1' | 'ascii', start = 0, end = this.data.length): string {
        const to = Math.min(end, this.data.length);
        const parts: string[] = [];
        for (let i = Math.max(0, start); i < to; i += TEXT_CHUNK_BYTES) {
            const raw = this.data.subarray(i, Math.min(to, i + TEXT_CHUNK_BYTES));
            const chunk = encoding === 'ascii' ? raw.map(b => b & 0x7f) : raw;
            /* spread-ok: at most TEXT_CHUNK_BYTES bytes */
            parts.push(String.fromCharCode(...chunk));
        }
        return parts.join('');
    }
}
