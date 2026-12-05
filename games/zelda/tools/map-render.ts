import { prepare, shadePixel, type Canvas, type Edges, type Look } from './map-pixel.js';
import type { RgbaImage } from './otex.js';
import { roundHalfEven } from './resample.js';
import type { Texture, ZeldaResources } from './resources.js';
import type { Batch, LayerTask, SceneTriangle } from './scene.js';

/*
 * The top-down render of one map layer (`maps/<id>.webp`): render_layer_task's raster in
 * tools/extract-zelda-local-assets.py. This file places triangles on the canvas and outlines the
 * result; map-pixel.ts colours each pixel. Projection and shading constants are double precision
 * (Python floats), per-pixel work float32 (numpy's).
 */

export const RENDER_WIDTH = 1200;
const f = Math.fround;
const OUTLINE: [number, number, number, number] = [42, 39, 34, 235];

interface Affine {
    a: number;
    b: number;
    tx: number;
    c: number;
    d: number;
    ty: number;
}

/** What every triangle of one layer is drawn with. */
interface Layer {
    res: ZeldaResources;
    canvas: Canvas;
    m: Affine;
    /** the floor's height band (yRange ± 45), or null for the whole scene */
    band: [number, number] | null;
}

/** The layer's render size and its world → pixel affine (the registry's, scaled to the render). */
function placement(task: LayerTask): { w: number; h: number; m: Affine } {
    const [vbW, vbH] = task.viewBox;
    const w = RENDER_WIDTH;
    const h = Math.max(1, roundHalfEven(w * (vbH / vbW)));
    const su = w / vbW;
    const sv = h / vbH;
    const [a, b, tx, c, d, ty] = task.affine;
    return { w, h, m: { a: a * su, b: b * su, tx: tx * su, c: c * sv, d: d * sv, ty: ty * sv } };
}

/** Renders the layer; null when nothing was drawn. */
export function renderLayer(
    res: ZeldaResources,
    task: LayerTask,
    batches: readonly Batch[],
): RgbaImage | null {
    const { w, h, m } = placement(task);
    const canvas: Canvas = {
        w,
        h,
        z: new Float32Array(w * h).fill(-1e9),
        rgb: new Uint8Array(w * h * 3),
        cov: new Uint8Array(w * h),
    };
    const band: Layer['band'] = task.yRange ? [task.yRange[0] - 45, task.yRange[1] + 45] : null;
    const layer: Layer = { res, canvas, m, band };
    let drawn = 0;
    for (const batch of batches) {
        for (const t of batch.tris) if (drawTriangle(layer, batch.translucent, t)) drawn++;
    }
    if (drawn === 0 && !canvas.cov.some(c => c > 0)) return null;
    return withOutline(canvas);
}

/* a triangle's world-space normal: length, and the raw components */
function normalOf(t: SceneTriangle) {
    const [p, q, r] = t.v;
    const [ux, uy, uz] = [q.x - p.x, q.y - p.y, q.z - p.z];
    const [vx, vy, vz] = [r.x - p.x, r.y - p.y, r.z - p.z];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    return { nx, ny, nz, len: Math.sqrt(nx * nx + ny * ny + nz * nz) };
}

/* the triangle on the canvas: pixel bounds and float32 edge terms; null off canvas or edge-on */
function edgesOf(t: SceneTriangle, m: Affine, canvas: Canvas): Edges | null {
    const [p, q, r] = t.v;
    const su = (v: SceneTriangle['v'][number]) => m.a * v.x + m.b * v.z + m.tx;
    const sv = (v: SceneTriangle['v'][number]) => m.c * v.x + m.d * v.z + m.ty;
    const [u0, u1, u2] = [su(p), su(q), su(r)];
    const [v0, v1, v2] = [sv(p), sv(q), sv(r)];
    const box: Edges['box'] = [
        Math.max(0, Math.floor(Math.min(u0, u1, u2))),
        Math.max(0, Math.floor(Math.min(v0, v1, v2))),
        Math.min(canvas.w - 1, Math.ceil(Math.max(u0, u1, u2))),
        Math.min(canvas.h - 1, Math.ceil(Math.max(v0, v1, v2))),
    ];
    if (box[0] > box[2] || box[1] > box[3]) return null;
    const den = (v1 - v2) * (u0 - u2) + (u2 - u1) * (v0 - v2);
    if (Math.abs(den) < 0.15) return null;
    return {
        box,
        a12: f(v1 - v2),
        a20: f(v2 - v0),
        b21: f(u2 - u1),
        b02: f(u0 - u2),
        u2: f(u2),
        v2: f(v2),
        inv: f(1 / den),
        y: [f(p.y), f(q.y), f(r.y)],
    };
}

/* outside the floor's band, edge-on, or facing down: not part of this map */
function skipped(layer: Layer, t: SceneTriangle, n: ReturnType<typeof normalOf>): boolean {
    const [p, q, r] = t.v;
    const avgY = (p.y + q.y + r.y) / 3;
    if (layer.band && (avgY < layer.band[0] || avgY > layer.band[1])) return true;
    return n.len < 1e-4 || n.ny / n.len < -0.38;
}

function drawTriangle(layer: Layer, translucent: boolean, t: SceneTriangle): boolean {
    const n = normalOf(t);
    if (skipped(layer, t, n)) return false;
    const e = edgesOf(t, layer.m, layer.canvas);
    if (!e) return false;
    const px = {
        c: layer.canvas,
        e,
        t,
        look: lookOf(layer.res, t, translucent, n),
        pre: prepare(t),
    };
    let drew = false;
    for (let y = e.box[1]; y <= e.box[3]; y++) {
        for (let x = e.box[0]; x <= e.box[2]; x++) if (shadePixel(px, x, y)) drew = true;
    }
    return drew && !translucent;
}

function lookOf(
    res: ZeldaResources,
    t: SceneTriangle,
    translucent: boolean,
    n: ReturnType<typeof normalOf>,
): Look {
    const up = n.ny / n.len;
    const sun = Math.max(
        0.6,
        Math.min(1.08, 0.7 + 0.3 * Math.max(0, up) + 0.12 * ((n.nx * 0.35 - n.nz * 0.35) / n.len)),
    );
    const tex = res.texture(t.tex, t.tlut, 256);
    let sec: Texture | null = null;
    if (!translucent && t.secTex && tex) {
        const s = res.texture(t.secTex, t.tlut, 256);
        /* only full-coverage terrain textures are blended, never small detail decals */
        if (s && s.width >= 16 && s.height >= 16 && minAlpha(s.image) >= 200) sec = s;
    }
    const pa = t.prim[3];
    return {
        translucent,
        lighting: t.lighting,
        sun,
        tex,
        sec,
        wrap0: [t.cms, t.cmt],
        wrap1: [t.cms1, t.cmt1],
        flatAlpha: t.v.every(v => v.a === 0) ? (pa > 16 ? pa / 255 : 0.75) : null,
    };
}

function minAlpha(img: RgbaImage): number {
    let min = 255;
    for (let i = 3; i < img.pixels.length; i += 4) min = Math.min(min, img.pixels[i] ?? 0);
    return min;
}

/* coverage dilated by 2 px along rows (the first half of a separable 5×5 max) */
function dilateRows(c: Canvas): Uint8Array {
    const rows = new Uint8Array(c.w * c.h);
    for (let y = 0; y < c.h; y++) {
        for (let x = 0; x < c.w; x++) {
            let m = 0;
            for (let k = Math.max(0, x - 2); k <= Math.min(c.w - 1, x + 2); k++) {
                m = Math.max(m, c.cov[y * c.w + k] ?? 0);
            }
            rows[y * c.w + x] = m;
        }
    }
    return rows;
}

/* whether an uncovered pixel is within 2 px (5×5, MaxFilter(5)) of a covered one */
function nearCovered(c: Canvas, rows: Uint8Array, x: number, y: number): boolean {
    for (let k = Math.max(0, y - 2); k <= Math.min(c.h - 1, y + 2); k++) {
        if ((rows[k * c.w + x] ?? 0) > 0) return true;
    }
    return false;
}

/* RGBA from colour and coverage, with a dark 2 px outline around everything drawn */
function withOutline(c: Canvas): RgbaImage {
    const out = new Uint8Array(c.w * c.h * 4);
    for (let i = 0; i < c.w * c.h; i++) {
        out.set(
            [c.rgb[i * 3] ?? 0, c.rgb[i * 3 + 1] ?? 0, c.rgb[i * 3 + 2] ?? 0, c.cov[i] ?? 0],
            i * 4,
        );
    }
    const rows = dilateRows(c);
    for (let y = 0; y < c.h; y++) {
        for (let x = 0; x < c.w; x++) {
            if ((c.cov[y * c.w + x] ?? 0) === 0 && nearCovered(c, rows, x, y)) {
                out.set(OUTLINE, (y * c.w + x) * 4);
            }
        }
    }
    return { width: c.w, height: c.h, pixels: out };
}
