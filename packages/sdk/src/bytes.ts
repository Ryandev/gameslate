/*
 * Bytes read from game memory or an input file: the read methods packs need, on a plain
 * Uint8Array. Plugins run in a sandbox without Node, so they can't use Buffer; the method names
 * match Buffer's so decoders read the same either way. Reads past the end throw a RangeError,
 * as Buffer's do.
 */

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
        const mask = encoding === 'ascii' ? 0x7f : 0xff;
        let out = '';
        for (let i = Math.max(0, start); i < Math.min(end, this.data.length); i++) {
            out += String.fromCharCode((this.data[i] ?? 0) & mask);
        }
        return out;
    }
}
