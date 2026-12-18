import { isPng, ICON_MAX_FILE_BYTES } from './png-decode.js';

/*
 * The PNG inside an `.ico` (GUIDES-19): most modern sites' favicon.ico holds PNG images. An entry
 * of the older bitmap kind isn't read (it would need its own decoder); the guide then has no icon
 * and its tab shows a letter. Every offset is checked against the file.
 */

const MAX_ENTRIES = 32;

/** The largest PNG image in an ICO file, or null (not an ICO, or no PNG image in it). */
export function pngOfIco(bytes: Uint8Array): Uint8Array | null {
    if (bytes.length < 6 || bytes.length > ICON_MAX_FILE_BYTES) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (view.getUint16(0, true) !== 0 || view.getUint16(2, true) !== 1) return null;
    const count = Math.min(view.getUint16(4, true), MAX_ENTRIES);
    let best: { size: number; data: Uint8Array } | null = null;
    for (let i = 0; i < count; i++) {
        const at = 6 + i * 16;
        if (at + 16 > bytes.length) break;
        const size = view.getUint32(at + 8, true);
        const offset = view.getUint32(at + 12, true);
        if (offset > bytes.length || size > bytes.length - offset) continue;
        const data = bytes.subarray(offset, offset + size);
        /* a width of 0 means 256 */
        const side = bytes[at] || 256;
        if (isPng(data) && (best === null || side > best.size)) best = { size: side, data };
    }
    return best?.data ?? null;
}
