import type { O2rArchive } from './o2r.js';

/*
 * An actor's model in its idle pose, as triangles: render_actor_token_task's first half in
 * tools/extract-zelda-local-assets.py. The skeleton (OSKL) names its limbs (OSLB), the first idle
 * animation (OANM) poses them, and each limb's display list (ODLT, F3DEX2 words) loads vertices
 * (OVTX) and draws triangles. Matrices are single precision, as the Python's numpy float32 ones.
 */

/** A 4×4 matrix, row-major, every entry a float32. */
export type Mat4 = Float32Array;

const f32 = Math.fround;

export function identity(): Mat4 {
    return Float32Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
}

/** a @ b in single precision (accumulated as float32, as numpy's float32 matmul does). */
export function mul(a: Mat4, b: Mat4): Mat4 {
    const out = new Float32Array(16);
    for (let i = 0; i < 4; i++) {
        for (let j = 0; j < 4; j++) {
            let acc = 0;
            for (let k = 0; k < 4; k++)
                acc = f32(acc + f32((a[i * 4 + k] ?? 0) * (b[k * 4 + j] ?? 0)));
            out[i * 4 + j] = acc;
        }
    }
    return out;
}

/** m @ (x, y, z, 1) in single precision: the first three components. */
export function transform(m: Mat4, x: number, y: number, z: number): [number, number, number] {
    const v = [f32(x), f32(y), f32(z), 1];
    const row = (i: number) => {
        let acc = 0;
        for (let k = 0; k < 4; k++) acc = f32(acc + f32((m[i * 4 + k] ?? 0) * (v[k] ?? 0)));
        return acc;
    };
    return [row(0), row(1), row(2)];
}

/** _mat_translate_rotate_zyx: rotation from binary angles (s16) Z·Y·X, then translation. */
export function translateRotateZyx(
    [tx, ty, tz]: readonly [number, number, number],
    [rx, ry, rz]: readonly [number, number, number],
): Mat4 {
    const a = (s16: number) => (s16 * Math.PI) / 32768;
    const [cx, sx] = [Math.cos(a(rx)), Math.sin(a(rx))];
    const [cy, sy] = [Math.cos(a(ry)), Math.sin(a(ry))];
    const [cz, sz] = [Math.cos(a(rz)), Math.sin(a(rz))];
    return Float32Array.of(
        cz * cy,
        cz * sy * sx - sz * cx,
        cz * sy * cx + sz * sx,
        tx,
        sz * cy,
        sz * sy * sx + cz * cx,
        sz * sy * cx - cz * sx,
        ty,
        -sy,
        cy * sx,
        cy * cx,
        tz,
        0,
        0,
        0,
        1,
    );
}

/** A vertex after its matrix: position, texture coordinates and colour. */
export interface Vertex {
    x: number;
    y: number;
    z: number;
    s: number;
    t: number;
}

/** One triangle with the render state it was drawn in. */
export interface Triangle {
    v: [Vertex, Vertex, Vertex];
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

const HEADER = 64;
export const magicOf = (raw: Uint8Array | undefined) =>
    raw && raw.length >= 8 ? String.fromCharCode(...raw.subarray(4, 8)) : '';

/* the ASCII paths in a resource matching `pattern` (the Python's re.findall over bytes) */
function asciiPaths(bytes: Uint8Array, pattern: RegExp): string[] {
    let text = '';
    for (let i = 0; i < bytes.length; i += 0x2000) {
        text += String.fromCharCode(...bytes.subarray(i, i + 0x2000));
    }
    return [...text.matchAll(pattern)].map(m => m[0]);
}

interface Limb {
    joint: [number, number, number];
    child: number;
    sibling: number;
    dl: string | null;
}

/* OSKL: limb count at +11, then length-prefixed paths; else any limb paths in the bytes */
function limbPaths(skel: Uint8Array): string[] {
    const view = new DataView(skel.buffer, skel.byteOffset, skel.byteLength);
    const out: string[] = [];
    if (skel.length >= 19) {
        const count = view.getUint32(11, true);
        let pos = 15;
        for (let n = 0; n < Math.min(count, 128); n++) {
            if (pos + 4 > skel.length) break;
            const len = view.getUint32(pos, true);
            pos += 4;
            if (len === 0 || pos + len > skel.length) break;
            out.push(String.fromCharCode(...skel.subarray(pos, pos + len)));
            pos += len;
        }
    }
    return out.length
        ? out
        : asciiPaths(skel, /objects\/[A-Za-z0-9_]+\/[A-Za-z0-9_]+[Ll]imb(?:_[0-9A-Fa-f]+)?/g);
}

/* OSLB: its display list is the first DL path in it; joint and links are its last 8 bytes */
function readLimb(raw: Uint8Array): Limb {
    const body = raw.subarray(HEADER);
    const view = new DataView(body.buffer, body.byteOffset, body.byteLength);
    const at = body.length - 8;
    const dl = asciiPaths(body, /objects\/[A-Za-z0-9_]+\/[A-Za-z0-9_]+DL[A-Za-z0-9_]*/g)[0] ?? null;
    return {
        joint: [view.getInt16(at, true), view.getInt16(at + 2, true), view.getInt16(at + 4, true)],
        child: body[at + 6] ?? 255,
        sibling: body[at + 7] ?? 255,
        dl,
    };
}

/* OANM (type 0): frame 0's root translation and each limb's rotation */
function idlePose(raw: Uint8Array | undefined, limbs: number) {
    const rots: Array<[number, number, number]> = Array.from({ length: limbs }, () => [0, 0, 0]);
    let root: [number, number, number] = [0, 0, 0];
    const body = raw?.subarray(HEADER);
    if (!body || body.length < 16) return { root, rots };
    const view = new DataView(body.buffer, body.byteOffset, body.byteLength);
    const type = view.getUint32(0, true);
    const dataCount = view.getUint32(6, true);
    if (type !== 0 || 14 + dataCount * 2 > body.length) return { root, rots };
    const data = (i: number) => view.getInt16(10 + i * 2, true);
    const jointCount = view.getUint32(10 + dataCount * 2, true);
    if (jointCount < 1 || 14 + dataCount * 2 + jointCount * 6 > body.length) return { root, rots };
    const idx = Array.from({ length: jointCount * 3 }, (_, i) =>
        view.getUint16(14 + dataCount * 2 + i * 2, true),
    );
    if (Math.max(...idx) >= dataCount) return { root, rots };
    const at = (i: number) => data(idx[i] ?? 0);
    root = [at(0), at(1), at(2)];
    for (let k = 0; k < Math.min(limbs, jointCount - 1); k++) {
        rots[k] = [at((k + 1) * 3), at((k + 1) * 3 + 1), at((k + 1) * 3 + 2)];
    }
    return { root, rots };
}

export interface ActorModel {
    calls: Array<{ dl: string; matrix: Mat4 }>;
    /** the limb matrices, in draw order, for segment-0x0D matrix loads */
    flex: Mat4[];
    eyeTex: string | null;
    mouthTex: string | null;
    anyTex: string | null;
    tlut: string | null;
}

/** The object's files (sorted, as the Python lists them), with each one's resource magic. */
function objectFiles(base: O2rArchive, objectDir: string) {
    const prefix = `objects/${objectDir}/`;
    const files = [...base.paths()].filter(p => p.startsWith(prefix)).sort();
    const magic = new Map(files.map(f => [f, magicOf(base.read(f))]));
    return { files, magic };
}

/* MM's treasure chest: gBoxChestSkel's base limb and closed lid, as fixed matrices */
function mmChest(base: O2rArchive, variant: string | null): ActorModel['calls'] {
    const suffix = variant === 'ornate' ? 'OrnateDL' : variant === 'gilded' ? 'GildedDL' : 'DL';
    const lid = mul(
        translateRotateZyx([0, 2733, 1982], [0, -16384, 0]),
        translateRotateZyx([0, 0, 0], [0, 0, -32768]),
    );
    return [
        {
            dl: `objects/object_box/gBoxChestBase${suffix}`,
            matrix: translateRotateZyx([0, 2700, 0], [0, 0, 0]),
        },
        { dl: `objects/object_box/gBoxChestLid${suffix}`, matrix: lid },
    ].filter(c => base.has(c.dl));
}

/** Where an actor's model is drawn from, and with which matrices. */
export function actorModel(
    base: O2rArchive,
    objectDir: string,
    variant: string | null,
    game: 'oot' | 'mm',
): ActorModel | null {
    const { files, magic } = objectFiles(base, objectDir);
    if (!files.length) return null;
    const isTex = (f: string) => magic.get(f) === 'XETO';
    const model: ActorModel = {
        calls: [],
        flex: [],
        eyeTex: files.find(f => /Eye.*(Open|0|Tex)/i.test(f) && isTex(f)) ?? null,
        mouthTex: files.find(f => /Mouth.*Tex/i.test(f) && isTex(f)) ?? null,
        anyTex: files.find(isTex) ?? null,
        tlut: files.find(f => f.includes('TLUT') && isTex(f)) ?? null,
    };
    if (objectDir === 'object_box' && game === 'mm') {
        model.calls = mmChest(base, variant);
        return model;
    }
    poseSkeleton(base, { files, magic }, { objectDir, variant, game }, model);
    if (!model.calls.length) {
        for (const f of files) {
            if (magic.get(f) === 'TLDO') model.calls.push({ dl: f, matrix: identity() });
        }
    }
    return model;
}

function poseSkeleton(
    base: O2rArchive,
    { files, magic }: { files: string[]; magic: Map<string, string> },
    actor: { objectDir: string; variant: string | null; game: 'oot' | 'mm' },
    model: ActorModel,
): void {
    const skel = files.find(f => magic.get(f) === 'LKSO');
    if (!skel) return;
    const anims = files.filter(f => magic.get(f) === 'MNAO');
    const anim = anims.find(a => /(Idle|Wait|Stand|Float|Hover|Fly|Walk)/i.test(a)) ?? anims[0];
    const limbs = limbPaths(base.read(skel)?.subarray(HEADER) ?? new Uint8Array())
        .filter(p => base.has(p))
        .map(p => readLimb(base.read(p) ?? new Uint8Array(HEADER + 8)));
    if (actor.game === 'oot' && actor.objectDir === 'object_box')
        ootChestLimbs(files, actor.variant, limbs);
    const { root, rots } = idlePose(anim ? base.read(anim) : undefined, limbs.length);
    const visited = new Set<number>();
    const walk = (idx: number, parent: Mat4): void => {
        const limb = limbs[idx];
        if (idx === 255 || !limb || visited.has(idx)) return;
        visited.add(idx);
        const m = mul(
            parent,
            translateRotateZyx(idx === 0 ? root : limb.joint, rots[idx] ?? [0, 0, 0]),
        );
        if (limb.dl && base.has(limb.dl)) {
            model.flex.push(m);
            model.calls.push({ dl: limb.dl, matrix: m });
        }
        walk(limb.child, m);
        walk(limb.sibling, parent);
    };
    if (limbs.length) walk(0, identity());
}

/* OoT's EnBox_PostLimbDraw puts the chest's display lists on limbs 0 and 2 at run time */
function ootChestLimbs(files: string[], variant: string | null, limbs: Limb[]): void {
    const isBoss = variant === 'ornate';
    const pick = (token: string) =>
        files
            .filter(f => f.endsWith('DL') && f.includes(token) && f.includes('BossKey') === isBoss)
            .sort()[0];
    const front = pick('ChestFront');
    const lid = pick('ChestSideAndLid') ?? pick('ChestSideAndTop');
    for (const [i, dl] of [
        [0, front],
        [2, lid],
    ] as const) {
        const limb = limbs[i];
        if (dl && limb) limbs[i] = { ...limb, dl };
    }
}
