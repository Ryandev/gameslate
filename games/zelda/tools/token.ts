import type { RgbaImage } from './otex.js';
import type { Triangle, Vertex } from './model.js';
import type { ZeldaResources } from './resources.js';

/*
 * A 128 px three-quarter portrait of a model's triangles: render_actor_token_task's second half.
 * The projection and framing are double precision (Python floats); the per-pixel work is numpy
 * float32, where a Python float meeting a float32 array becomes float32 first (NEP 50), so every
 * such step is `fround` of float32 operands, in the Python's order.
 */

const S = 128;
const PAD = 8;
const f = Math.fround;

const YAW = (-24 * Math.PI) / 180;
const PITCH = (18 * Math.PI) / 180;
const [CY, SY, CP, SP] = [Math.cos(YAW), Math.sin(YAW), Math.cos(PITCH), Math.sin(PITCH)];

function project(v: Vertex): [number, number, number] {
    const xr = v.x * CY + v.z * SY;
    const zr = -v.x * SY + v.z * CY;
    return [xr, v.y * CP - zr * SP, v.y * SP + zr * CP];
}

/* _wrap_coord: clamp (2, 3), mirror (1) or wrap (0) a texel coordinate */
function wrap(uv: number, mode: number, size: number): number {
    if (size <= 1) return 0;
    const i = Math.floor(uv) | 0;
    if (mode >= 2) return Math.min(size - 1, Math.max(0, i));
    if (mode === 1) {
        const period = size * 2;
        const m = ((i % period) + period) % period;
        return m >= size ? period - 1 - m : m;
    }
    return ((i % size) + size) % size;
}

/** The framing: where model space lands in the 128 px square. */
function framing(tris: readonly Triangle[]) {
    const pts = tris.flatMap(t => t.v.map(project));
    let [minX, maxX, minY, maxY] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, y] of pts) {
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
    }
    const spanX = Math.max(1, maxX - minX);
    let spanY = Math.max(1, maxY - minY);
    /* a tall standing figure is framed from the shoulders up, so its face reads on the map */
    if (spanY > spanX * 1.45) {
        minY = maxY - spanX * 1.25;
        spanY = Math.max(1, maxY - minY);
    }
    return {
        scale: (S - 2 * PAD) / Math.max(spanX, spanY),
        midX: 0.5 * (minX + maxX),
        midY: 0.5 * (minY + maxY),
    };
}

interface Raster {
    z: Float32Array;
    rgba: Uint8Array;
}

/** Renders the token; null when nothing visible was drawn. */
export function renderToken(res: ZeldaResources, tris: readonly Triangle[]): RgbaImage | null {
    if (!tris.length) return null;
    const frame = framing(tris);
    const raster: Raster = {
        z: new Float32Array(S * S).fill(-1e9),
        rgba: new Uint8Array(S * S * 4),
    };
    for (const t of tris) drawTriangle(res, raster, frame, t);
    for (let i = 3; i < raster.rgba.length; i += 4) {
        if ((raster.rgba[i] ?? 0) > 0) return { width: S, height: S, pixels: raster.rgba };
    }
    return null;
}

/** A triangle on screen: its pixel bounds and the float32 terms of its barycentric weights. */
interface OnScreen {
    box: [number, number, number, number];
    a12: number;
    a20: number;
    b21: number;
    b02: number;
    u2: number;
    v2: number;
    invD: number;
    z: [number, number, number];
}

/* the projection, bounds and edge terms; null for a triangle off screen or edge-on */
type Projected = [number, number, number];

function onScreen(
    p: readonly [Projected, Projected, Projected],
    frame: ReturnType<typeof framing>,
): OnScreen | null {
    const su = ([x]: Projected) => S * 0.5 + (x - frame.midX) * frame.scale;
    const sv = ([, y]: Projected) => S * 0.5 - (y - frame.midY) * frame.scale;
    const [u0, u1, u2] = [su(p[0]), su(p[1]), su(p[2])];
    const [v0, v1, v2] = [sv(p[0]), sv(p[1]), sv(p[2])];
    const box: OnScreen['box'] = [
        Math.max(0, Math.floor(Math.min(u0, u1, u2))),
        Math.max(0, Math.floor(Math.min(v0, v1, v2))),
        Math.min(S - 1, Math.ceil(Math.max(u0, u1, u2))),
        Math.min(S - 1, Math.ceil(Math.max(v0, v1, v2))),
    ];
    if (box[0] > box[2] || box[1] > box[3]) return null;
    const den = (v1 - v2) * (u0 - u2) + (u2 - u1) * (v0 - v2);
    if (Math.abs(den) < 0.05) return null;
    return {
        box,
        a12: f(v1 - v2),
        a20: f(v2 - v0),
        b21: f(u2 - u1),
        b02: f(u0 - u2),
        u2: f(u2),
        v2: f(v2),
        invD: f(1 / den),
        z: [f(p[0][2]), f(p[1][2]), f(p[2][2])],
    };
}

const EDGE = f(-1e-4);
const DEPTH_SLACK = f(0.25);

/* A pixel's weights and depth if it's inside and not behind what's drawn; null otherwise. */
function cover(
    t: OnScreen,
    x: number,
    y: number,
    zbuf: number,
): { w: [number, number, number]; z: number } | null {
    const dx = f(f(x + 0.5) - t.u2);
    const dy = f(f(y + 0.5) - t.v2);
    const w0 = f(f(f(t.a12 * dx) + f(t.b21 * dy)) * t.invD);
    const w1 = f(f(f(t.a20 * dx) + f(t.b02 * dy)) * t.invD);
    const w2 = f(f(1 - w0) - w1);
    if (w0 < EDGE || w1 < EDGE || w2 < EDGE) return null;
    const z = f(f(f(w0 * t.z[0]) + f(w1 * t.z[1])) + f(w2 * t.z[2]));
    return z < f(zbuf - DEPTH_SLACK) ? null : { w: [w0, w1, w2], z };
}

function drawTriangle(
    res: ZeldaResources,
    raster: Raster,
    frame: ReturnType<typeof framing>,
    t: Triangle,
): void {
    const p: [Projected, Projected, Projected] = [
        project(t.v[0]),
        project(t.v[1]),
        project(t.v[2]),
    ];
    const screen = onScreen(p, frame);
    if (!screen) return;
    const shade = shadeOf(p);
    const tex = res.texture(t.tex, t.tlut, S);
    const [bx0, by0, bx1, by1] = screen.box;
    for (let y = by0; y <= by1; y++) {
        for (let x = bx0; x <= bx1; x++) {
            const at = y * S + x;
            const hit = cover(screen, x, y, raster.z[at] ?? 0);
            if (!hit) continue;
            const c = texel(t, tex, hit.w, shade);
            if (c[3] <= 32) continue;
            raster.z[at] = hit.z;
            raster.rgba.set([c[0], c[1], c[2], 255], at * 4);
        }
    }
}

/* flat shade from the face normal, as the Python lights a token */
function shadeOf(p: Array<[number, number, number]>): number {
    const zero: [number, number, number] = [0, 0, 0];
    const [a, b, c] = [p[0] ?? zero, p[1] ?? zero, p[2] ?? zero];
    const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const nl = Math.max(1e-4, Math.sqrt(nx * nx + ny * ny + nz * nz));
    return Math.max(0.72, Math.min(1.12, 0.78 + 0.26 * Math.abs(nz / nl) + 0.1 * (ny / nl)));
}

/* one pixel's colour: the texture's texel (or the primitive colour) times the shade */
function texel(
    t: Triangle,
    tex: ReturnType<ZeldaResources['texture']>,
    w: [number, number, number],
    shade: number,
): [number, number, number, number] {
    const fs = f(shade);
    const clip = (v: number) => Math.min(255, Math.max(0, Math.trunc(v)));
    const lit = (v: number) => clip(f(f(v) * fs));
    /* np.full(prim * shade, float32): the product in double precision, rounded once */
    if (!tex) {
        const flat = (v: number) => clip(f(v * shade));
        return [flat(t.prim[0]), flat(t.prim[1]), flat(t.prim[2]), t.prim[3]];
    }
    const { width: tw, height: th } = tex.image;
    const interp = (k: 's' | 't') =>
        f(f(f(w[0] * f(t.v[0][k])) + f(w[1] * f(t.v[1][k]))) + f(w[2] * f(t.v[2][k])));
    const s = f(
        f(f(f(interp('s') * f(t.scaleS)) / f(32)) - f(t.uls)) * f(tw / Math.max(1, tex.width)),
    );
    const tt = f(
        f(f(f(interp('t') * f(t.scaleT)) / f(32)) - f(t.ult)) * f(th / Math.max(1, tex.height)),
    );
    const at = (wrap(tt, t.cmt, th) * tw + wrap(s, t.cms, tw)) * 4;
    const px = tex.image.pixels;
    return [lit(px[at] ?? 0), lit(px[at + 1] ?? 0), lit(px[at + 2] ?? 0), px[at + 3] ?? 0];
}
