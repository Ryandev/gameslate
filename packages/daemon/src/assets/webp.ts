import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import webpModule from '@jsquash/webp/codec/enc/webp_enc_simd.js';
import type { Rgba } from '@mabelguide/sources';
import { guard } from '@mabelguide/sdk';

/*
 * RGBA → WebP for the images plugins return as pixels: Google's libwebp, built for WebAssembly by
 * the Squoosh project (@jsquash/webp, Apache-2.0). Loaded once per extraction job; encoding is then
 * synchronous, like the PNG encoder.
 */

const WASM_FILE = 'webp_enc.wasm';

/* libwebp's settings, as jsquash's defaults (meta.js), which match cwebp's */
const BASE_OPTIONS = {
    quality: 75,
    target_size: 0,
    target_PSNR: 0,
    method: 4,
    sns_strength: 50,
    filter_strength: 60,
    filter_sharpness: 0,
    filter_type: 1,
    partitions: 0,
    segments: 4,
    pass: 1,
    show_compressed: 0,
    preprocessing: 0,
    autofilter: 0,
    partition_limit: 0,
    alpha_compression: 1,
    alpha_filtering: 1,
    alpha_quality: 100,
    lossless: 0,
    exact: 0,
    image_hint: 0,
    emulate_jpeg_size: 0,
    thread_level: 0,
    low_memory: 0,
    near_lossless: 100,
    use_delta_palette: 0,
    use_sharp_yuv: 0,
};
/* For lossless, quality is effort: 80 is what Pillow (the Python renderer) uses. */
const LOSSLESS_EFFORT = 80;

export interface WebpEncoder {
    /** lossless, or lossy at `quality` (1–100) */
    encode(img: Rgba, quality: number | 'lossless'): Uint8Array;
}

/** The encoder's WebAssembly: the copy next to the daemon's bundle, else the installed package's. */
function wasmFile(): string {
    const bundled = path.join(path.dirname(fileURLToPath(import.meta.url)), WASM_FILE);
    if (fs.existsSync(bundled)) return bundled;
    const pkg = createRequire(import.meta.url).resolve('@jsquash/webp/package.json');
    return path.join(path.dirname(pkg), 'codec/enc/webp_enc_simd.wasm');
}

export async function loadWebpEncoder(): Promise<WebpEncoder> {
    const compiled = await WebAssembly.compile(fs.readFileSync(wasmFile()));
    const module = await webpModule({
        noInitialRun: true,
        instantiateWasm: (
            imports: WebAssembly.Imports,
            done: (instance: WebAssembly.Instance) => void,
        ) => {
            const instance = new WebAssembly.Instance(compiled, imports);
            done(instance);
            return instance.exports;
        },
    });
    return {
        encode(img, quality) {
            const options =
                quality === 'lossless'
                    ? { ...BASE_OPTIONS, lossless: 1, quality: LOSSLESS_EFFORT }
                    : { ...BASE_OPTIONS, quality };
            const out = module.encode(img.pixels, img.width, img.height, options);
            guard(out, `libwebp could not encode a ${img.width}×${img.height} image`);
            return out;
        },
    };
}
