import type { Texture } from './resources.js';
import type { SceneTriangle } from './scene.js';

/*
 * One map-layer pixel, as render_layer_task colours it: coverage and depth, the shade (sun, or the
 * vertex colours with lighting off), the texel (with terrain's second texture blended under it),
 * then written opaque or blended translucent over what's drawn. Every step is numpy float32: a
 * Python float meeting a float32 array becomes float32 first, so each is `fround` of float32
 * operands, in the Python's order.
 */

const f = Math.fround;
const EDGE = f(-1e-4);
const DEPTH_SLACK = f(0.5);
const PAPER = [f(234), f(229), f(218)];

export interface Canvas {
    w: number;
    h: number;
    z: Float32Array;
    rgb: Uint8Array;
    cov: Uint8Array;
}

/** A triangle on the canvas: pixel bounds and the float32 terms of its barycentric weights. */
export interface Edges {
    box: [number, number, number, number];
    a12: number;
    a20: number;
    b21: number;
    b02: number;
    u2: number;
    v2: number;
    inv: number;
    y: [number, number, number];
}

/** The colour model of one triangle: everything that doesn't change per pixel. */
export interface Look {
    translucent: boolean;
    lighting: boolean;
    sun: number;
    tex: Texture | null;
    sec: Texture | null;
    /** wrap modes of tile 0 and tile 1 */
    wrap0: readonly [number, number];
    wrap1: readonly [number, number];
    /** a python float when every vertex alpha is zero (the prim alpha), else null (per pixel) */
    flatAlpha: number | null;
}

type Tri = [number, number, number];

/** A triangle's per-pixel inputs, rounded to float32 once. */
interface Prepared {
    a: Tri;
    s: Tri;
    t: Tri;
    r: Tri;
    g: Tri;
    b: Tri;
}

/** Everything one triangle's pixels share. */
export interface TrianglePixels {
    c: Canvas;
    e: Edges;
    t: SceneTriangle;
    look: Look;
    pre: Prepared;
}

export function prepare(t: SceneTriangle): Prepared {
    const [p, q, r] = t.v;
    const tri = (k: 'a' | 's' | 't' | 'r' | 'g' | 'b'): Tri => [f(p[k]), f(q[k]), f(r[k])];
    return { a: tri('a'), s: tri('s'), t: tri('t'), r: tri('r'), g: tri('g'), b: tri('b') };
}

/* Per-pixel scratch (no allocation per pixel: the sandbox's interpreter is slow at it). */
const W = new Float64Array(3);
const SH = new Float64Array(3);
const RGBA = new Float64Array(4);
let elev = 0;

/* weights (into W) and elevation of a pixel inside and not below what's drawn */
function cover(c: Canvas, e: Edges, x: number, y: number): boolean {
    const dx = f(f(x + 0.5) - e.u2);
    const dy = f(f(y + 0.5) - e.v2);
    const w0 = f(f(f(e.a12 * dx) + f(e.b21 * dy)) * e.inv);
    const w1 = f(f(f(e.a20 * dx) + f(e.b02 * dy)) * e.inv);
    const w2 = f(f(1 - w0) - w1);
    if (w0 < EDGE || w1 < EDGE || w2 < EDGE) return false;
    const z = f(f(f(w0 * e.y[0]) + f(w1 * e.y[1])) + f(w2 * e.y[2]));
    if (z < f((c.z[y * c.w + x] ?? 0) - DEPTH_SLACK)) return false;
    W[0] = w0;
    W[1] = w1;
    W[2] = w2;
    elev = z;
    return true;
}

/* the float32 weighted sum w0·a + w1·b + w2·c of float32 vertex values */
const blend = (v: Tri) =>
    f(f(f((W[0] ?? 0) * v[0]) + f((W[1] ?? 0) * v[1])) + f((W[2] ?? 0) * v[2]));

const clip8 = (v: number) => Math.min(255, Math.max(0, Math.trunc(v)));

/* _wrap_coord: clamp (2, 3), mirror (1) or wrap (0) a texel coordinate */
function wrap(uv: number, mode: number, size: number): number {
    if (size <= 1) return 0;
    const i = Math.floor(uv) | 0;
    if (mode >= 2) return Math.min(size - 1, Math.max(0, i));
    if (mode === 1) {
        const period = size * 2;
        const k = ((i % period) + period) % period;
        return k >= size ? period - 1 - k : k;
    }
    return ((i % size) + size) % size;
}

/* the texel's byte offset for texture coordinates (s, t) under wrap modes [cms, cmt] */
function sample(tex: Texture, s: number, t: number, [cms, cmt]: readonly [number, number]): number {
    const { width: tw, height: th } = tex.image;
    return (wrap(t, cmt, th) * tw + wrap(s, cms, tw)) * 4;
}

/** One pixel: shade it, write it (opaque) or blend it (translucent); true when written. */
export function shadePixel(px: TrianglePixels, x: number, y: number): boolean {
    const { c, look } = px;
    if (!cover(c, px.e, x, y)) return false;
    const vtxA = f(blend(px.pre.a) / f(255));
    shadeInto(look, px.pre);
    colourInto(px, vtxA, look.flatAlpha ?? vtxA);
    const at = y * c.w + x;
    /* untextured with every vertex alpha zero: numpy's alpha is a python float, so is the blend */
    if (look.translucent) return blendPixel(c, at, !look.tex && look.flatAlpha !== null);
    if (!((RGBA[3] ?? 0) > f(0.12))) return false;
    c.z[at] = elev;
    c.rgb[at * 3] = clip8(RGBA[0] ?? 0);
    c.rgb[at * 3 + 1] = clip8(RGBA[1] ?? 0);
    c.rgb[at * 3 + 2] = clip8(RGBA[2] ?? 0);
    c.cov[at] = 255;
    return true;
}

/* sun light, or (lighting off) the vertex colours lifted and lit, into SH */
function shadeInto(look: Look, pre: Prepared): void {
    const sun = f(look.sun);
    if (look.lighting) {
        SH.fill(sun);
        return;
    }
    const lift = (v: Tri) => f(f(f(0.44) + f(f(0.62) * f(blend(v) / f(255)))) * sun);
    SH[0] = lift(pre.r);
    SH[1] = lift(pre.g);
    SH[2] = lift(pre.b);
}

/* the pixel's colour and alpha before writing, into RGBA */
function colourInto(px: TrianglePixels, vtxA: number, eff: number): void {
    const { t, look } = px;
    if (look.tex) {
        texturedInto(px, look.tex, vtxA, eff);
        return;
    }
    const [pr, pg, pb, pa] = t.prim;
    RGBA[0] = f(pr * (SH[0] ?? 0));
    RGBA[1] = f(pg * (SH[1] ?? 0));
    RGBA[2] = f(pb * (SH[2] ?? 0));
    if (!look.translucent) RGBA[3] = 1;
    else RGBA[3] = look.flatAlpha !== null ? (pa / 255) * eff : f(f(pa / 255) * eff);
}

/* a texel's position in its (fitted) texture from the pixel's texture coordinates */
function texelAt(
    tex: Texture,
    base: { s: number; t: number },
    offsets: { s: number; t: number },
    modes: readonly [number, number],
): number {
    return sample(
        tex,
        f(f(base.s - f(offsets.s)) * f(tex.image.width / Math.max(1, tex.width))),
        f(f(base.t - f(offsets.t)) * f(tex.image.height / Math.max(1, tex.height))),
        modes,
    );
}

function texturedInto(px: TrianglePixels, tex: Texture, vtxA: number, eff: number): void {
    const { t, look, pre } = px;
    const base = {
        s: f(f(blend(pre.s) * f(t.scaleS)) / f(32)),
        t: f(f(blend(pre.t) * f(t.scaleT)) / f(32)),
    };
    const at = texelAt(tex, base, { s: t.uls, t: t.ult }, look.wrap0);
    const p = tex.image.pixels;
    let r0 = f(p[at] ?? 0);
    let g0 = f(p[at + 1] ?? 0);
    let b0 = f(p[at + 2] ?? 0);
    let a0 = f(f(p[at + 3] ?? 0) / f(255));
    if (look.sec) {
        /* opaque terrain: the vertex alpha blends tile 0 over tile 1 (it never punches holes) */
        const at1 = texelAt(look.sec, base, { s: t.uls1, t: t.ult1 }, look.wrap1);
        const sp = look.sec.image.pixels;
        const ws = Math.min(1, Math.max(0, vtxA));
        const rest = f(1 - ws);
        r0 = f(f(r0 * ws) + f(f(sp[at1] ?? 0) * rest));
        g0 = f(f(g0 * ws) + f(f(sp[at1 + 1] ?? 0) * rest));
        b0 = f(f(b0 * ws) + f(f(sp[at1 + 2] ?? 0) * rest));
        a0 = Math.max(a0, f(f(sp[at1 + 3] ?? 0) / f(255)));
    }
    RGBA[0] = f(r0 * (SH[0] ?? 0));
    RGBA[1] = f(g0 * (SH[1] ?? 0));
    RGBA[2] = f(b0 * (SH[2] ?? 0));
    RGBA[3] = look.translucent ? f(a0 * f(eff)) : a0;
}

/* a translucent pixel over what's drawn (or the paper colour), at 72% of its alpha, at most 88% */
function blendPixel(c: Canvas, at: number, exact: boolean): boolean {
    const a = RGBA[3] ?? 0;
    const al = exact
        ? Math.min(0.88, Math.max(0, a * 0.72))
        : Math.min(f(0.88), Math.max(0, f(a * f(0.72))));
    if (!(al > (exact ? 0.05 : f(0.05)))) return false;
    const has = (c.cov[at] ?? 0) > 0;
    for (let i = 0; i < 3; i++) {
        const dst = has ? f(c.rgb[at * 3 + i] ?? 0) : (PAPER[i] ?? 0);
        const src = RGBA[i] ?? 0;
        const mixed = exact ? dst * (1 - al) + src * al : f(f(dst * f(1 - al)) + f(src * al));
        c.rgb[at * 3 + i] = clip8(mixed);
    }
    c.cov[at] = 255;
    return true;
}
