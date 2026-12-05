import type { RgbaImage } from './otex.js';

/*
 * Pillow's convolution resize (Resample.c) for RGBA, pixel for pixel, so the port draws HD textures
 * exactly as the Python renderer does: alpha is premultiplied first and unpremultiplied after
 * (Image.resize converts RGBA to RGBa), each axis is one pass of 8-bit fixed-point coefficients,
 * horizontal then vertical.
 */

export interface ResampleFilter {
    support: number;
    weight(x: number): number;
}

export const BILINEAR: ResampleFilter = {
    support: 1,
    weight: x => {
        const a = Math.abs(x);
        return a < 1 ? 1 - a : 0;
    },
};

const sinc = (x: number): number => {
    if (x === 0) return 1;
    const px = x * Math.PI;
    return Math.sin(px) / px;
};

export const LANCZOS: ResampleFilter = {
    support: 3,
    weight: x => (x >= -3 && x < 3 ? sinc(x) * sinc(x / 3) : 0),
};

const PRECISION_BITS = 32 - 8 - 2;
const ROUNDING = 1 << (PRECISION_BITS - 1);

interface Coefficients {
    /** taps per output pixel (the stride of `weights`) */
    taps: number;
    /** per output pixel: first source pixel and how many it reads */
    first: Int32Array;
    count: Int32Array;
    /** fixed-point weights, `taps` per output pixel */
    weights: Int32Array;
}

/* precompute_coeffs + normalize_coeffs_8bpc */
function coefficients(inSize: number, outSize: number, filter: ResampleFilter): Coefficients {
    const scale = inSize / outSize;
    const filterScale = Math.max(scale, 1);
    const support = filter.support * filterScale;
    const taps = Math.ceil(support) * 2 + 1;
    const first = new Int32Array(outSize);
    const count = new Int32Array(outSize);
    const weights = new Int32Array(outSize * taps);
    const k = new Float64Array(taps);
    for (let xx = 0; xx < outSize; xx++) {
        const center = (xx + 0.5) * scale;
        const xmin = Math.max(0, Math.trunc(center - support + 0.5));
        const xmax = Math.min(inSize, Math.trunc(center + support + 0.5)) - xmin;
        let total = 0;
        for (let x = 0; x < xmax; x++) {
            const w = filter.weight((x + xmin - center + 0.5) / filterScale);
            k[x] = w;
            total += w;
        }
        for (let x = 0; x < xmax; x++) {
            const w = total !== 0 ? (k[x] ?? 0) / total : (k[x] ?? 0);
            const fixed = w * (1 << PRECISION_BITS);
            weights[xx * taps + x] = Math.trunc(w < 0 ? fixed - 0.5 : fixed + 0.5);
        }
        first[xx] = xmin;
        count[xx] = xmax;
    }
    return { taps, first, count, weights };
}

const clip8 = (v: number): number =>
    v >= 1 << (PRECISION_BITS + 8) ? 255 : v <= 0 ? 0 : v >> PRECISION_BITS;

/** One axis's pass over RGBA pixels: along rows (`horizontal`, starting at source row
 * `rowOffset`) or down columns. */
interface Pass {
    src: Uint8Array;
    srcWidth: number;
    rowOffset: number;
    out: { width: number; height: number };
    c: Coefficients;
    horizontal: boolean;
}

function pass({ src, srcWidth, rowOffset, out, c, horizontal }: Pass): Uint8Array {
    const dst = new Uint8Array(out.width * out.height * 4);
    /* step between taps in the source: one pixel along a row, one row down a column */
    const step = horizontal ? 4 : srcWidth * 4;
    for (let y = 0; y < out.height; y++) {
        for (let x = 0; x < out.width; x++) {
            const o = horizontal ? x : y;
            const first = c.first[o] ?? 0;
            const n = c.count[o] ?? 0;
            const k = o * c.taps;
            let at = horizontal
                ? ((y + rowOffset) * srcWidth + first) * 4
                : (first * srcWidth + x) * 4;
            /* the channels unrolled, no array per pixel: the sandbox's interpreter is slow at both */
            let s0 = ROUNDING;
            let s1 = ROUNDING;
            let s2 = ROUNDING;
            let s3 = ROUNDING;
            for (let t = 0; t < n; t++, at += step) {
                const w = c.weights[k + t] ?? 0;
                s0 += (src[at] ?? 0) * w;
                s1 += (src[at + 1] ?? 0) * w;
                s2 += (src[at + 2] ?? 0) * w;
                s3 += (src[at + 3] ?? 0) * w;
            }
            const to = (y * out.width + x) * 4;
            dst[to] = clip8(s0);
            dst[to + 1] = clip8(s1);
            dst[to + 2] = clip8(s2);
            dst[to + 3] = clip8(s3);
        }
    }
    return dst;
}

/* Convert.c rgbA2rgba: MULDIV255 */
function premultiply(px: Uint8Array): Uint8Array {
    const out = new Uint8Array(px.length);
    for (let i = 0; i < px.length; i += 4) {
        const a = px[i + 3] ?? 0;
        for (let ch = 0; ch < 3; ch++) {
            const t = (px[i + ch] ?? 0) * a + 128;
            out[i + ch] = ((t >> 8) + t) >> 8;
        }
        out[i + 3] = a;
    }
    return out;
}

/* Convert.c rgba2rgbA */
function unpremultiply(px: Uint8Array): Uint8Array {
    const out = new Uint8Array(px.length);
    for (let i = 0; i < px.length; i += 4) {
        const a = px[i + 3] ?? 0;
        for (let ch = 0; ch < 3; ch++) {
            const v = px[i + ch] ?? 0;
            out[i + ch] = a === 0 || a === 255 ? v : Math.min(255, Math.trunc((255 * v) / a));
        }
        out[i + 3] = a;
    }
    return out;
}

/** Image.resize((width, height), filter) on an RGBA image, as Pillow computes it. */
export function resample(
    img: RgbaImage,
    width: number,
    height: number,
    filter: ResampleFilter,
): RgbaImage {
    if (width === img.width && height === img.height) return { ...img, pixels: img.pixels.slice() };
    const horizontal = coefficients(img.width, width, filter);
    const vertical = coefficients(img.height, height, filter);
    let px = premultiply(img.pixels);
    const vert = (src: Uint8Array, srcWidth: number) =>
        pass({
            src,
            srcWidth,
            rowOffset: 0,
            out: { width: srcWidth, height },
            c: vertical,
            horizontal: false,
        });
    /* Horizontal pass first, always: Pillow 11 (the PC's, which drew the Python renderer's output)
     * does. Pillow 12+ goes vertical first when the height shrinks by more than twice the width's
     * pixels, which changes tall textures by a level or so. */
    let rowsWidth = img.width;
    if (width !== img.width) {
        /* only the source rows the vertical pass reads */
        const firstRow = vertical.first[0] ?? 0;
        const lastRow = (vertical.first[height - 1] ?? 0) + (vertical.count[height - 1] ?? 0);
        px = pass({
            src: px,
            srcWidth: img.width,
            rowOffset: firstRow,
            out: { width, height: lastRow - firstRow },
            c: horizontal,
            horizontal: true,
        });
        for (let i = 0; i < height; i++) vertical.first[i] = (vertical.first[i] ?? 0) - firstRow;
        rowsWidth = width;
    }
    if (height !== img.height) px = vert(px, rowsWidth);
    return { width, height, pixels: unpremultiply(px) };
}

/** Python's round(): halves go to the even neighbour. */
export function roundHalfEven(v: number): number {
    const r = Math.round(v);
    return Math.abs(v % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r;
}

/** A texture bigger than `maxDim` scaled (bilinear) to fit it, as decode_otex(max_dim) does. */
export function fitWithin(tex: RgbaImage, maxDim: number): RgbaImage {
    if (tex.width <= maxDim && tex.height <= maxDim) return tex;
    const scale = maxDim / Math.max(tex.width, tex.height);
    const w = Math.max(1, roundHalfEven(tex.width * scale));
    const h = Math.max(1, roundHalfEven(tex.height * scale));
    return resample(tex, w, h, BILINEAR);
}
