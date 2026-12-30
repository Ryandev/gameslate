import { encodePng, type Rgba } from '@mabelguide/sources';
import { pngOfIco } from './ico.js';
import { decodePng, isPng } from './png-decode.js';

/*
 * A guide's icon as the daemon keeps and serves it (GUIDES-12): a square 64-pixel PNG made from
 * the pixels of the site's own file, never the file. A site's bytes can carry what a PNG decoder
 * is told to skip (text chunks, a second image); re-encoding keeps only the picture.
 */

export const ICON_SIDE = 64;

export type IconResult = { ok: true; png: Buffer } | { ok: false; problem: string };

/** `img` scaled to `ICON_SIDE` square by averaging the source pixels each one covers. */
export function scaleToIcon(img: Rgba): Rgba {
    const pixels = new Uint8Array(ICON_SIDE * ICON_SIDE * 4);
    for (let y = 0; y < ICON_SIDE; y++) {
        const y0 = Math.floor((y * img.height) / ICON_SIDE);
        const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * img.height) / ICON_SIDE));
        for (let x = 0; x < ICON_SIDE; x++) {
            const x0 = Math.floor((x * img.width) / ICON_SIDE);
            const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * img.width) / ICON_SIDE));
            /* colour weighted by alpha, so a clear pixel's hidden colour doesn't bleed in */
            let r = 0;
            let g = 0;
            let b = 0;
            let a = 0;
            let n = 0;
            for (let sy = y0; sy < y1; sy++) {
                for (let sx = x0; sx < x1; sx++) {
                    const i = (sy * img.width + sx) * 4;
                    const alpha = img.pixels[i + 3] ?? 0;
                    r += (img.pixels[i] ?? 0) * alpha;
                    g += (img.pixels[i + 1] ?? 0) * alpha;
                    b += (img.pixels[i + 2] ?? 0) * alpha;
                    a += alpha;
                    n += 1;
                }
            }
            const o = (y * ICON_SIDE + x) * 4;
            if (a > 0) pixels.set([r / a, g / a, b / a, a / n].map(Math.round), o);
        }
    }
    return { width: ICON_SIDE, height: ICON_SIDE, pixels };
}

/** The icon from a downloaded file: a PNG, or an ICO holding one. Square images only. */
export function iconFromBytes(bytes: Uint8Array): IconResult {
    const png = isPng(bytes) ? bytes : pngOfIco(bytes);
    if (png === null) return { ok: false, problem: 'it is not a PNG, or an ICO with a PNG in it' };
    const decoded = decodePng(png);
    if (!decoded.ok) return decoded;
    const { image } = decoded;
    if (image.width !== image.height) return { ok: false, problem: 'the icon is not square' };
    return { ok: true, png: encodePng(scaleToIcon(image)) };
}
