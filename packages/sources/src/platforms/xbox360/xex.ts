/*
 * An Xbox 360 executable's header (XEX2, as `default.xex` on a game disc has it): the execution
 * info that names the game (title id, media id, version), the address its PE image loads at, and
 * the checksum and timestamp of that PE image, which say whether the code an emulator runs is
 * this executable's. Field layout: Xenia's src/xenia/kernel/util/xex2_info.h (xex2_header,
 * xex2_opt_execution_info, xex2_opt_checksum_timedate), all big-endian.
 */

/** "XEX2": the header's magic. */
export const XEX2_MAGIC = 0x58455832;
/** Where the optional headers start: magic, module flags, header size, reserved, security info
 * offset, optional header count. */
const OPT_HEADERS_OFFSET = 0x18;
const HEADER_SIZE_OFFSET = 0x08;
const SECURITY_INFO_OFFSET = 0x10;
const OPT_HEADER_COUNT_OFFSET = 0x14;
/* the security info's load address: header size, image size, a 256-byte signature, info size,
 * image flags, then this */
const SECURITY_LOAD_ADDRESS_OFFSET = 0x110;
/* a header is a few KB to some tens of KB; more is not a header */
export const XEX_HEADER_MAX_BYTES = 1024 * 1024;
const OPT_HEADER_MAX_COUNT = 64;

const KEY_EXECUTION_INFO = 0x00040006;
const KEY_IMAGE_BASE = 0x00010201;
const KEY_CHECKSUM_TIMEDATE = 0x00018002;
const EXECUTION_INFO_BYTES = 24;
const CHECKSUM_TIMEDATE_BYTES = 8;

/** What an XEX2 header says about the game and its code. */
export interface Xex {
    /** the title id, 8 hex digits (`53450812`) */
    titleId: string;
    /** the disc's media id, 8 hex digits */
    mediaId: string;
    /** the executable's version, as packed in the header (major 4 bits, minor 4, build 16, qfe 8) */
    version: number;
    discNumber: number;
    discCount: number;
    /** where the PE image loads in the guest */
    imageBase: number;
    /** the PE image's own CheckSum and TimeDateStamp (its optional and file headers) */
    peChecksum: number;
    peTimestamp: number;
}

const hex8 = (n: number) => n.toString(16).toUpperCase().padStart(8, '0');

/** `version` as `major.minor.build.qfe`. */
export function xexVersionText(version: number): string {
    return [version >>> 28, (version >>> 24) & 0xf, (version >>> 8) & 0xffff, version & 0xff].join(
        '.',
    );
}

/** How many bytes the header at the start of `head` says it has (its PE data starts there);
 * null when `head` doesn't start with an XEX2 header. */
export function xexHeaderBytes(head: Uint8Array): number | null {
    if (head.length < OPT_HEADERS_OFFSET) return null;
    const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
    if (view.getUint32(0, false) !== XEX2_MAGIC) return null;
    return view.getUint32(HEADER_SIZE_OFFSET, false);
}

/* Each optional header's key and value: the value is the data itself when the key's low byte is
 * 0 or 1, and otherwise the offset of the data in the header. */
function optionalHeaders(view: DataView): Map<number, number> {
    const count = view.getUint32(OPT_HEADER_COUNT_OFFSET, false);
    if (count > OPT_HEADER_MAX_COUNT || OPT_HEADERS_OFFSET + count * 8 > view.byteLength) {
        throw new Error(`an XEX2 header with ${count} optional headers, past its own end`);
    }
    const out = new Map<number, number>();
    for (let i = 0; i < count; i++) {
        const at = OPT_HEADERS_OFFSET + i * 8;
        out.set(view.getUint32(at, false), view.getUint32(at + 4, false));
    }
    return out;
}

/* the offset of an optional header's `length` bytes, checked to lie inside the header */
function dataAt(view: DataView, headers: Map<number, number>, key: number, length: number) {
    const offset = headers.get(key);
    if (offset === undefined) return null;
    if (offset + length > view.byteLength) {
        throw new Error(
            `an XEX2 header whose optional header 0x${hex8(key)} lies past its end (offset 0x${offset.toString(16)})`,
        );
    }
    return offset;
}

/**
 * The executable a whole XEX2 header (`xexHeaderBytes` long) describes; null when it isn't one.
 * Throws when it is an XEX2 header without what names the game and its code (execution info, the
 * PE image's checksum and timestamp, a load address): a game that can't be told from another is
 * refused, never guessed.
 */
export function readXex(header: Uint8Array): Xex | null {
    const size = xexHeaderBytes(header);
    if (size === null) return null;
    if (header.length < size) {
        throw new Error(
            `an XEX2 header ${header.length} bytes long, short of the ${size} it says it has`,
        );
    }
    const view = new DataView(header.buffer, header.byteOffset, size);
    const headers = optionalHeaders(view);
    const exec = dataAt(view, headers, KEY_EXECUTION_INFO, EXECUTION_INFO_BYTES);
    if (exec === null) throw new Error('an XEX2 header without execution info (no title id)');
    const stamp = dataAt(view, headers, KEY_CHECKSUM_TIMEDATE, CHECKSUM_TIMEDATE_BYTES);
    if (stamp === null) {
        throw new Error(
            "an XEX2 header without its PE image's checksum and timestamp, so the code an emulator runs can't be checked against it",
        );
    }
    return {
        mediaId: hex8(view.getUint32(exec, false)),
        version: view.getUint32(exec + 4, false),
        titleId: hex8(view.getUint32(exec + 12, false)),
        discNumber: view.getUint8(exec + 18),
        discCount: view.getUint8(exec + 19),
        imageBase: headers.get(KEY_IMAGE_BASE) ?? securityLoadAddress(view),
        peChecksum: view.getUint32(stamp, false),
        peTimestamp: view.getUint32(stamp + 4, false),
    };
}

/* the load address in the security info, where the image base optional header is absent */
function securityLoadAddress(view: DataView): number {
    const at = view.getUint32(SECURITY_INFO_OFFSET, false) + SECURITY_LOAD_ADDRESS_OFFSET;
    if (at + 4 > view.byteLength) {
        throw new Error('an XEX2 header without a load address for its PE image');
    }
    return view.getUint32(at, false);
}
