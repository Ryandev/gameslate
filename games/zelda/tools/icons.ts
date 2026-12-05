import { MM_ICON_RESOURCES, OOT_ICON_SYMBOLS } from './data/icon-tables.js';
import type { O2rArchive } from './o2r.js';
import { decodeOtex, type RgbaImage } from './otex.js';
import { fitWithin, LANCZOS, resample, roundHalfEven } from './resample.js';

/*
 * Item, mask and quest icons from the player's archive (`icons/<id>.webp`), as the Python
 * renderer draws them: the item's texture scaled by whole-pixel sampling to fit 120 px, centred
 * on a 128 px transparent square.
 */

export type ZeldaGame = 'oot' | 'mm';

const ICON_PX = 128;
const FIT_PX = 120;
/* decode_otex(max_dim=128): a bigger (HD) texture is first scaled down to fit this */
const MAX_SOURCE_PX = ICON_PX;

/** Each item's texture path in the archive. OoT names textures by symbol: the first path ending
 * in it (outside alternate assets and scenes) is the one, as the Python renderer picks. */
export function iconPaths(archive: O2rArchive, game: ZeldaGame): Map<string, string> {
    if (game === 'mm') return new Map(Object.entries(MM_ICON_RESOURCES));
    const bySymbol = new Map<string, string>();
    for (const p of archive.paths()) {
        if (p.startsWith('alt/') || p.startsWith('scenes/')) continue;
        const symbol = p.slice(p.lastIndexOf('/') + 1);
        if (!bySymbol.has(symbol)) bySymbol.set(symbol, p);
    }
    const out = new Map<string, string>();
    for (const [item, symbol] of Object.entries(OOT_ICON_SYMBOLS)) {
        const at = bySymbol.get(symbol);
        if (at) out.set(item, at);
    }
    return out;
}

/**
 * Source pixel for each output pixel along one axis, as Pillow's NEAREST resize picks them
 * (ImagingScaleAffine): start half a step in and keep adding the step. The running sum's
 * floating-point error decides ties, so this is exactly not `floor((i + 0.5) * scale)`.
 */
function nearestSources(from: number, to: number): Int32Array {
    const step = from / to;
    const out = new Int32Array(to);
    let at = step * 0.5;
    for (let i = 0; i < to; i++) {
        out[i] = Math.min(from - 1, Math.trunc(at));
        at += step;
    }
    return out;
}

/** Nearest-neighbour resize, pixel for pixel as Pillow's (the Python renderer's) */
export function resizeNearest(img: RgbaImage, width: number, height: number): RgbaImage {
    const xs = nearestSources(img.width, width);
    const ys = nearestSources(img.height, height);
    const pixels = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
        const row = (ys[y] ?? 0) * img.width;
        for (let x = 0; x < width; x++) {
            const from = (row + (xs[x] ?? 0)) * 4;
            pixels.set(img.pixels.subarray(from, from + 4), (y * width + x) * 4);
        }
    }
    return { width, height, pixels };
}

/**
 * One icon from its texture, null when it isn't a texture. A texture pack's is scaled smoothly
 * (Lanczos), a vanilla one by whole pixels, as the Python renderer draws them.
 */
export function iconFrom(raw: Uint8Array, fromMod = false): RgbaImage | null {
    const decoded = decodeOtex(raw);
    if (!decoded) return null;
    const tex = fitWithin(decoded, MAX_SOURCE_PX);
    if (tex.width === ICON_PX && tex.height === ICON_PX) return tex;
    const scale = Math.min(FIT_PX / tex.width, FIT_PX / tex.height);
    const w = Math.max(1, roundHalfEven(tex.width * scale));
    const h = Math.max(1, roundHalfEven(tex.height * scale));
    const resized = fromMod ? resample(tex, w, h, LANCZOS) : resizeNearest(tex, w, h);
    const canvas = new Uint8Array(ICON_PX * ICON_PX * 4);
    const left = Math.floor((ICON_PX - w) / 2);
    const top = Math.floor((ICON_PX - h) / 2);
    for (let y = 0; y < h; y++) {
        const row = resized.pixels.subarray(y * w * 4, (y + 1) * w * 4);
        canvas.set(row, ((top + y) * ICON_PX + left) * 4);
    }
    return { width: ICON_PX, height: ICON_PX, pixels: canvas };
}
