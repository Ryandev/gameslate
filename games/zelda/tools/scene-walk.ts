import type { ZeldaResources } from './resources.js';
import type { Batch, SceneTriangle, SceneVertex } from './scene.js';

/*
 * A layer's display lists walked into triangle batches, as render_layer_task's walk_dl does: raw
 * scene vertices (rooms are drawn at world coordinates), two texture tiles (terrain blends tile 1
 * under tile 0), the geometry mode's lighting bit, and the render mode's translucency.
 */

const OTR_16B_OPS = new Set([0x20, 0x31, 0x32, 0x33, 0x35, 0x36]);
const G_LIGHTING = 0x00020000;
const G_CULL_BACK = 0x00000400;
const MAX_DEPTH = 18;

/* OVTX vertices with their colours, raw */
function parseSceneVertices(raw: Uint8Array | undefined): SceneVertex[] | null {
    if (!raw || raw.length < 72 || String.fromCharCode(...raw.subarray(4, 8)) !== 'RRAO')
        return null;
    const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    const count = view.getUint32(68, true);
    if (count === 0 || 72 + count * 16 > raw.length) return null;
    return Array.from({ length: count }, (_, i) => {
        const at = 72 + i * 16;
        return {
            x: view.getInt16(at, true),
            y: view.getInt16(at + 2, true),
            z: view.getInt16(at + 4, true),
            s: view.getInt16(at + 8, true),
            t: view.getInt16(at + 10, true),
            r: raw[at + 12] ?? 0,
            g: raw[at + 13] ?? 0,
            b: raw[at + 14] ?? 0,
            a: raw[at + 15] ?? 0,
        };
    });
}

interface State {
    vbuf: Array<SceneVertex | null>;
    lastTimg: string | null;
    tmemMap: Map<number, string>;
    tileTmem: Map<number, number>;
    tex: string | null;
    secTex: string | null;
    tlut: string | null;
    cms: number;
    cmt: number;
    cms1: number;
    cmt1: number;
    scaleS: number;
    scaleT: number;
    uls: number;
    ult: number;
    uls1: number;
    ult1: number;
    geomMode: number;
    prim: [number, number, number, number];
    translucent: boolean;
}

/** Shared by every list of one layer: the resources, caches, and the scene's fallback texture. */
export interface LayerWalk {
    res: ZeldaResources;
    sceneAnyTex: string | null;
    words: Map<string, Uint32Array | null>;
    vertices: Map<string, SceneVertex[] | null>;
}

interface Walk {
    ctx: LayerWalk;
    st: State;
    tris: SceneTriangle[];
}

interface Command {
    op: number;
    w0: number;
    w1: number;
}

function wordsOf(ctx: LayerWalk, dl: string): Uint32Array | null {
    const known = ctx.words.get(dl);
    if (known !== undefined) return known;
    const raw = ctx.res.base.has(dl) ? ctx.res.base.read(dl) : undefined;
    let words: Uint32Array | null = null;
    if (raw && raw.length >= 72 && String.fromCharCode(...raw.subarray(4, 8)) === 'TLDO') {
        const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
        words = Uint32Array.from({ length: Math.floor((raw.length - 72) / 4) }, (_, i) =>
            view.getUint32(72 + i * 4, true),
        );
    }
    ctx.words.set(dl, words);
    return words;
}

function verticesOf(ctx: LayerWalk, path: string): SceneVertex[] | null {
    if (!ctx.vertices.has(path)) {
        ctx.vertices.set(
            path,
            parseSceneVertices(ctx.res.base.has(path) ? ctx.res.base.read(path) : undefined),
        );
    }
    return ctx.vertices.get(path) ?? null;
}

/** One entry list's batch (null when it drew nothing), starting from a fresh state. */
export function walkEntry(ctx: LayerWalk, entry: string): Batch | null {
    const w: Walk = { ctx, st: freshState(), tris: [] };
    walkList(w, entry, 0, new Set());
    return w.tris.length ? { translucent: w.st.translucent, tris: w.tris } : null;
}

function freshState(): State {
    return {
        vbuf: new Array<SceneVertex | null>(64).fill(null),
        lastTimg: null,
        tmemMap: new Map(),
        tileTmem: new Map(),
        tex: null,
        secTex: null,
        tlut: null,
        cms: 0,
        cmt: 0,
        cms1: 0,
        cmt1: 0,
        scaleS: 1,
        scaleT: 1,
        uls: 0,
        ult: 0,
        uls1: 0,
        ult1: 0,
        geomMode: G_LIGHTING | G_CULL_BACK,
        prim: [255, 255, 255, 255],
        translucent: false,
    };
}

function walkList(w: Walk, dl: string, depth: number, visited: Set<string>): void {
    if (depth > MAX_DEPTH || visited.has(dl)) return;
    const words = wordsOf(w.ctx, dl);
    if (!words || !words.length) return;
    visited.add(dl);
    const call = (p: string) => walkList(w, p, depth + 1, visited);
    for (let i = 0; i >= 0 && i + 1 < words.length;) i = step(w, words, i, call);
    visited.delete(dl);
}

/* one command at word i: the next command's index, or -1 when the list ends here */
function step(w: Walk, words: Uint32Array, i: number, call: (p: string) => void): number {
    const cmd = { op: ((words[i] ?? 0) >>> 24) & 0xff, w0: words[i] ?? 0, w1: words[i + 1] ?? 0 };
    if (OTR_16B_OPS.has(cmd.op)) {
        if (i + 3 >= words.length) return -1;
        const path = w.ctx.res.pathOf(words[i + 2] ?? 0, words[i + 3] ?? 0);
        return resourceCommand(w, cmd, path, call) ? -1 : i + 4;
    }
    if (cmd.op === 0xdf) return -1;
    COMMANDS[cmd.op]?.(w, cmd);
    return i + 2;
}

/* a 16-byte command naming a resource; true when the list ends here */
function resourceCommand(
    w: Walk,
    cmd: Command,
    path: string | undefined,
    call: (p: string) => void,
): boolean {
    const { st } = w;
    switch (cmd.op) {
        case 0x20:
            st.lastTimg = path ?? null;
            return false;
        case 0x32:
            loadVertices(w, cmd, path);
            return false;
        case 0x31:
            if (path) call(path);
            return ((cmd.w0 >>> 16) & 0xff) === 1;
        case 0x35:
            if (!path) return false;
            call(path);
            return true;
        default:
            return false;
    }
}

function loadVertices(w: Walk, { w0, w1 }: Command, path: string | undefined): void {
    const numv = (w0 >>> 12) & 0xff;
    const at = Math.max(0, ((w0 & 0xff) >>> 1) - numv);
    const off = Math.floor((w1 >>> 0) / 16);
    const va = path ? verticesOf(w.ctx, path) : null;
    if (!va) return;
    const end = Math.min(numv, va.length - off, 64 - at);
    for (let k = 0; k < Math.max(0, end); k++) w.st.vbuf[at + k] = va[off + k] ?? null;
}

function setTile({ st }: Walk, { w0, w1 }: Command): void {
    const tmem = w0 & 0x1ff;
    const tile = (w1 >>> 24) & 0x7;
    st.tileTmem.set(tile, tmem);
    if (tile === 0) {
        st.cmt = (w1 >>> 18) & 0x3;
        st.cms = (w1 >>> 8) & 0x3;
        const t = st.tmemMap.get(tmem);
        if (t !== undefined) st.tex = t;
    } else if (tile === 1) {
        st.cmt1 = (w1 >>> 18) & 0x3;
        st.cms1 = (w1 >>> 8) & 0x3;
        st.secTex = st.tmemMap.get(tmem) ?? null;
    }
}

function loadTexture({ st }: Walk, { w1 }: Command): void {
    const tile = (w1 >>> 24) & 0x7;
    const tmem = st.tileTmem.get(tile) ?? 0;
    if (!st.lastTimg) return;
    st.tmemMap.set(tmem, st.lastTimg);
    if (tile === 0 || tmem === 0) st.tex = st.lastTimg;
}

function setTileSize({ st }: Walk, { w0, w1 }: Command): void {
    const tile = (w1 >>> 24) & 0x7;
    const s = ((w0 >>> 12) & 0xfff) / 4;
    const t = (w0 & 0xfff) / 4;
    if (tile === 0) [st.uls, st.ult] = [s, t];
    else if (tile === 1) [st.uls1, st.ult1] = [s, t];
}

function triangle({ st, tris }: Walk, w: number): void {
    const [a, b, c] = [
        st.vbuf[((w >>> 16) & 0xff) >>> 1],
        st.vbuf[((w >>> 8) & 0xff) >>> 1],
        st.vbuf[(w & 0xff) >>> 1],
    ];
    if (!a || !b || !c) return;
    tris.push({
        v: [a, b, c],
        tex: st.tex,
        tlut: st.tlut,
        cms: st.cms,
        cmt: st.cmt,
        scaleS: st.scaleS,
        scaleT: st.scaleT,
        uls: st.uls,
        ult: st.ult,
        lighting: (st.geomMode & G_LIGHTING) !== 0,
        prim: st.prim,
        secTex: st.secTex && st.secTex !== st.tex ? st.secTex : null,
        cms1: st.cms1,
        cmt1: st.cmt1,
        uls1: st.uls1,
        ult1: st.ult1,
    });
}

const COMMANDS: Partial<Record<number, (w: Walk, cmd: Command) => void>> = {
    0xfd: ({ st, ctx }) => {
        if (!st.lastTimg && ctx.sceneAnyTex) st.lastTimg = ctx.sceneAnyTex;
    },
    0xd7: ({ st }, { w1 }) => {
        const ss = (w1 >>> 16) & 0xffff;
        const tt = w1 & 0xffff;
        st.scaleS = ss ? ss / 65536 : 1;
        st.scaleT = tt ? tt / 65536 : 1;
    },
    0xd9: ({ st }, { w0, w1 }) => {
        /* python ints are unbounded: ~clear has every high bit set, so this keeps them */
        const clear = ~(w0 & 0x00ffffff) & 0x00ffffff;
        st.geomMode = ((st.geomMode & ~clear) | w1) >>> 0;
    },
    0xfa: ({ st }, { w1 }) => {
        st.prim = [(w1 >>> 24) & 0xff, (w1 >>> 16) & 0xff, (w1 >>> 8) & 0xff, w1 & 0xff];
    },
    0xe2: ({ st }, { w1 }) => {
        if ((w1 & 0x00000c00) === 0x00000c00) st.translucent = true;
    },
    0xf5: setTile,
    0xf3: loadTexture,
    0xf4: loadTexture,
    0xf0: ({ st }) => {
        if (st.lastTimg) st.tlut = st.lastTimg;
    },
    0xf2: setTileSize,
    0x05: (w, { w0 }) => triangle(w, w0),
    0x06: (w, { w0, w1 }) => {
        triangle(w, w0);
        triangle(w, w1);
    },
};
