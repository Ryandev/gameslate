import {
    magicOf,
    transform,
    type ActorModel,
    type Mat4,
    type Triangle,
    type Vertex,
} from './model.js';
import type { ZeldaResources } from './resources.js';

/*
 * Walking a model's display lists (ODLT: F3DEX2 words) into triangles, as walk_dl in
 * render_actor_token_task does: vertex loads through the current matrix, texture and tile state,
 * calls into other lists, and the triangles drawn with whatever state is current.
 */

/* OVTX vertices: x y z flag s t (s16 / u16), r g b a */
function parseVertices(raw: Uint8Array | undefined): Int16Array[] | null {
    if (!raw || raw.length < 72 || magicOf(raw) !== 'RRAO') return null;
    const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    const count = view.getUint32(68, true);
    if (count === 0 || 72 + count * 16 > raw.length) return null;
    return Array.from({ length: count }, (_, i) => {
        const at = 72 + i * 16;
        return Int16Array.of(
            view.getInt16(at, true),
            view.getInt16(at + 2, true),
            view.getInt16(at + 4, true),
            view.getInt16(at + 8, true),
            view.getInt16(at + 10, true),
        );
    });
}

/* F3DEX2 commands whose second half is a 64-bit resource CRC (OTR's 16-byte forms) */
const OTR_16B_OPS = new Set([0x20, 0x31, 0x32, 0x33, 0x35, 0x36]);

interface DrawState {
    vbuf: Array<Vertex | null>;
    matrix: Mat4;
    lastTimg: string | null;
    tmemMap: Map<number, string>;
    tileTmem: Map<number, number>;
    tex: string | null;
    tlut: string | null;
    cms: number;
    cmt: number;
    scaleS: number;
    scaleT: number;
    uls: number;
    ult: number;
    prim: [number, number, number, number];
}

/** What a walk reads from and writes to. */
interface Walk {
    res: ZeldaResources;
    model: ActorModel;
    vtx: (path: string) => Int16Array[] | null;
    tris: Triangle[];
    st: DrawState;
}

interface Command {
    op: number;
    w0: number;
    w1: number;
}

/** The model's triangles, walking each call's display list as the Python's walk_dl does. */
export function modelTriangles(res: ZeldaResources, model: ActorModel): Triangle[] {
    const tris: Triangle[] = [];
    const vertices = new Map<string, Int16Array[] | null>();
    const vtx = (p: string) => {
        if (!vertices.has(p)) vertices.set(p, parseVertices(res.base.read(p)));
        return vertices.get(p) ?? null;
    };
    for (const call of model.calls) {
        const walk: Walk = { res, model, vtx, tris, st: freshState(model, call.matrix) };
        walkList(walk, call.dl, 0, new Set());
    }
    return tris;
}

/* each call starts from the same state (the Python resets it per draw call) */
function freshState(model: ActorModel, matrix: Mat4): DrawState {
    return {
        vbuf: new Array<Vertex | null>(64).fill(null),
        matrix,
        lastTimg: null,
        tmemMap: new Map(),
        tileTmem: new Map(),
        tex: null,
        tlut: model.tlut,
        cms: 0,
        cmt: 0,
        scaleS: 1,
        scaleT: 1,
        uls: 0,
        ult: 0,
        prim: [240, 240, 240, 255],
    };
}

function walkList(w: Walk, dl: string, depth: number, visited: Set<string>): void {
    if (depth > 14 || visited.has(dl) || !w.res.base.has(dl)) return;
    const raw = w.res.base.read(dl);
    if (!raw || raw.length < 72 || magicOf(raw) !== 'TLDO') return;
    visited.add(dl);
    const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    const n = Math.floor((raw.length - 72) / 4);
    const word = (i: number) => view.getUint32(72 + i * 4, true);
    for (let i = 0; i + 1 < n;) {
        const cmd = { op: (word(i) >>> 24) & 0xff, w0: word(i), w1: word(i + 1) };
        if (OTR_16B_OPS.has(cmd.op)) {
            if (i + 3 >= n) break;
            const path = w.res.pathOf(word(i + 2), word(i + 3));
            i += 4;
            if (resourceCommand(w, cmd, path, () => walkList(w, path ?? '', depth + 1, visited))) {
                break;
            }
            continue;
        }
        i += 2;
        if (cmd.op === 0xdf) break;
        COMMANDS[cmd.op]?.(w, cmd);
    }
    visited.delete(dl);
}

/* A 16-byte command naming a resource; true when the list ends here (a branch, or a call that
 * doesn't return). */
function resourceCommand(
    w: Walk,
    cmd: Command,
    path: string | undefined,
    call: () => void,
): boolean {
    const { st, model } = w;
    if (cmd.op === 0x20) st.lastTimg = path ?? model.eyeTex ?? model.anyTex;
    else if (cmd.op === 0x32 && path) loadVertices(st, cmd, w.vtx(path));
    else if ((cmd.op === 0x31 || cmd.op === 0x35) && path) {
        call();
        return cmd.op === 0x35 || ((cmd.w0 >>> 16) & 0xff) === 1;
    }
    return false;
}

function loadVertices(st: DrawState, { w0, w1 }: Command, va: Int16Array[] | null): void {
    if (!va) return;
    const numv = (w0 >>> 12) & 0xff;
    const at = Math.max(0, ((w0 & 0xff) >>> 1) - numv);
    const off = Math.floor((w1 >>> 0) / 16);
    for (let k = 0; k < Math.max(0, Math.min(numv, va.length - off, 64 - at)); k++) {
        const v = va[off + k];
        if (!v) continue;
        const [x, y, z] = transform(st.matrix, v[0] ?? 0, v[1] ?? 0, v[2] ?? 0);
        st.vbuf[at + k] = { x, y, z, s: v[3] ?? 0, t: v[4] ?? 0 };
    }
}

function setTile({ st }: Walk, { w0, w1 }: Command): void {
    const tmem = w0 & 0x1ff;
    const tile = (w1 >>> 24) & 0x7;
    st.tileTmem.set(tile, tmem);
    if (tile !== 0) return;
    st.cmt = (w1 >>> 18) & 0x3;
    st.cms = (w1 >>> 8) & 0x3;
    const t = st.tmemMap.get(tmem);
    if (t !== undefined) st.tex = t;
}

function loadTexture({ st }: Walk, { w1 }: Command): void {
    const tile = (w1 >>> 24) & 0x7;
    const tmem = st.tileTmem.get(tile) ?? 0;
    if (!st.lastTimg) return;
    st.tmemMap.set(tmem, st.lastTimg);
    if (tile === 0 || tmem === 0) st.tex = st.lastTimg;
}

function triangle({ st, tris }: Walk, w: number): void {
    const [a, b, c] = [
        st.vbuf[((w >>> 16) & 0xff) >>> 1],
        st.vbuf[((w >>> 8) & 0xff) >>> 1],
        st.vbuf[(w & 0xff) >>> 1],
    ];
    if (!a || !b || !c) return;
    const { tex, tlut, cms, cmt, scaleS, scaleT, uls, ult, prim } = st;
    tris.push({ v: [a, b, c], tex, tlut, cms, cmt, scaleS, scaleT, uls, ult, prim });
}

/* The two-word commands the walk follows (state, textures, triangles). */
const COMMANDS: Partial<Record<number, (w: Walk, cmd: Command) => void>> = {
    0xda: ({ st, model }, { w1 }) => {
        if (w1 >>> 24 !== 0x0d) return;
        const m = model.flex[Math.floor((w1 & 0xffffff) / 64)];
        if (m) st.matrix = m;
    },
    0xfd: ({ st, model }, { w1 }) => {
        const mouth = ((w1 >>> 24) & 0xff) === 0x09 && model.mouthTex;
        st.lastTimg = mouth || (model.eyeTex ?? model.anyTex);
    },
    0xd7: ({ st }, { w1 }) => {
        const ss = (w1 >>> 16) & 0xffff;
        const tt = w1 & 0xffff;
        st.scaleS = ss ? ss / 65536 : 1;
        st.scaleT = tt ? tt / 65536 : 1;
    },
    0xfa: ({ st }, { w1 }) => {
        st.prim = [(w1 >>> 24) & 0xff, (w1 >>> 16) & 0xff, (w1 >>> 8) & 0xff, w1 & 0xff];
    },
    0xf5: setTile,
    0xf3: loadTexture,
    0xf4: loadTexture,
    0xf0: ({ st }) => {
        if (st.lastTimg) st.tlut = st.lastTimg;
    },
    0xf2: ({ st }, { w0, w1 }) => {
        if (((w1 >>> 24) & 0x7) !== 0) return;
        st.uls = ((w0 >>> 12) & 0xfff) / 4;
        st.ult = (w0 & 0xfff) / 4;
    },
    0x05: (w, { w0 }) => triangle(w, w0),
    0x06: (w, { w0, w1 }) => {
        triangle(w, w0);
        triangle(w, w1);
    },
};
