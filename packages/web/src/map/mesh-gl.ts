import { GS3D_VERTEX_BYTES, parseMesh, type CellView } from '@mabelguide/sdk';
import { LIFT_GLSL } from './mesh-look.js';

/*
 * Locally extracted 3D floor meshes (GS3D .bin + texture atlas .webp, never committed): loading with
 * a small memory cache, and the WebGL program that draws them with map-projection.ts's maths.
 * The GS3D layout (versions 1 to 3) is the sdk's gs3d.ts.
 */

export interface ParsedMeshData {
    /** what the opaque triangles draw: vertices (GS3D version 1) or indices (version 2) */
    opaqueVerts: number;
    /** the same for the translucent triangles, drawn after them */
    xluVerts: number;
    centerY: number;
    /** the vertices, 36 bytes each */
    rawBuffer: ArrayBuffer;
    /** version 2's indices (opaque, then translucent) into those vertices; null in version 1 */
    indices: Uint16Array | Uint32Array | null;
    /** version 3's cell of each triangle (opaque first); null when the mesh names no cells */
    triangleCells: (string | undefined)[] | null;
    atlasBitmap: HTMLImageElement;
}

/**
 * The buffers of a GS3D mesh, version 1, 2 or 3, checked: throws why the bytes aren't one (the
 * sdk's `meshProblem`), so a damaged file says so instead of drawing nothing.
 */
export function meshBuffers(bytes: Uint8Array): Omit<ParsedMeshData, 'atlasBitmap'> {
    const mesh = parseMesh(bytes);
    return {
        opaqueVerts: mesh.opaqueCount,
        xluVerts: mesh.xluCount,
        centerY: mesh.centerY,
        rawBuffer: mesh.vertices.slice().buffer,
        indices: mesh.indices,
        triangleCells: mesh.triangleCells,
    };
}

/** Whether a triangle of the mesh is drawn: it names no cell, or its cell is one the view draws. */
const cellDrawn = (view: CellView, cell: string | undefined) => view(cell) === 'shown';

/**
 * What the spoiler level lets the 3D map draw of a version 3 mesh (MAP-96): only the triangles
 * whose cell the view draws, each pass keeping its order. A mesh that names no cells comes back as
 * it is. The cells a view doesn't know (not named, not read) are drawn, as MAP-19's are.
 */
export function meshDrawn(data: ParsedMeshData, view: CellView): ParsedMeshData {
    const { indices, triangleCells } = data;
    if (!indices || !triangleCells) return data;
    const kept: number[] = [];
    let opaqueKept = 0;
    triangleCells.forEach((cell, t) => {
        if (!cellDrawn(view, cell)) return;
        kept.push(t);
        if (t * 3 < data.opaqueVerts) opaqueKept++;
    });
    const out = new (indices instanceof Uint32Array ? Uint32Array : Uint16Array)(kept.length * 3);
    kept.forEach((t, n) => out.set(indices.subarray(t * 3, t * 3 + 3), n * 3));
    return {
        ...data,
        indices: out,
        opaqueVerts: opaqueKept * 3,
        xluVerts: (kept.length - opaqueKept) * 3,
    };
}

const distinctCellsOf = new WeakMap<ParsedMeshData, (string | undefined)[]>();

/** The distinct cells a mesh's triangles name (undefined for no cell), found once per mesh. */
function distinctCells(data: ParsedMeshData): (string | undefined)[] {
    let cells = distinctCellsOf.get(data);
    if (!cells) {
        cells = [...new Set(data.triangleCells ?? [])];
        distinctCellsOf.set(data, cells);
    }
    return cells;
}

/**
 * Which triangles `meshDrawn` keeps, as a string: equal while the same ones are drawn. It asks the
 * view once per distinct cell, not once per triangle, since the effect that reads it runs on every
 * render of the map.
 */
export function meshDrawnKey(data: ParsedMeshData, view: CellView): string {
    return distinctCells(data)
        .map(cell => (cellDrawn(view, cell) ? '1' : '0'))
        .join('');
}

/** A version 2 mesh's vertices written out per index, for a GL that can't take its 32-bit indices. */
export function withoutIndices(data: ParsedMeshData): ParsedMeshData {
    const { indices } = data;
    if (!indices) return data;
    const from = new Uint8Array(data.rawBuffer);
    const out = new Uint8Array(indices.length * GS3D_VERTEX_BYTES);
    indices.forEach((at, i) =>
        out.set(
            from.subarray(at * GS3D_VERTEX_BYTES, (at + 1) * GS3D_VERTEX_BYTES),
            i * GS3D_VERTEX_BYTES,
        ),
    );
    return { ...data, rawBuffer: out.buffer, indices: null };
}

const KEPT_MESHES_MAX = 13;
const meshMemCache = new Map<string, ParsedMeshData>();
/* the loads under way, so that everyone asking for a mesh at once shares one request and picture */
const meshLoads = new Map<string, Promise<ParsedMeshData | null>>();

/**
 * Forgets every kept mesh, and keeps none still loading (a device found unpaired keeps nothing of
 * the PC, PAIRING-72).
 */
export const forgetKeptMeshes = (): void => {
    meshMemCache.clear();
    meshLoads.clear();
};

function keepMesh(key: string, mesh: ParsedMeshData): void {
    const oldest = meshMemCache.keys().next().value;
    if (oldest !== undefined && meshMemCache.size >= KEPT_MESHES_MAX) meshMemCache.delete(oldest);
    meshMemCache.set(key, mesh);
}

/** A floor's mesh and picture, or null when the PC didn't give both; throws when the file is no mesh. */
export async function loadMeshAndAtlas(
    gameId: string,
    layerId: string,
    assetRev = '',
    imageExt: 'webp' | 'png' = 'webp',
): Promise<ParsedMeshData | null> {
    const key = `${gameId}:${layerId}:${assetRev}:${imageExt}`;
    const here = meshMemCache.get(key) ?? meshLoads.get(key);
    if (here) return here;
    // Revision query busts device caches after the user re-extracts renders on the PC
    const load = fetchMeshAndAtlas(
        `${gameId}/meshes/${layerId}`,
        imageExt,
        assetRev ? `?r=${assetRev}` : '',
    );
    meshLoads.set(key, load);
    /* forgotten meanwhile (forgetKeptMeshes): neither kept nor taken out of a newer load's place */
    const isCurrent = () => meshLoads.get(key) === load;
    try {
        const mesh = await load;
        if (mesh && isCurrent()) keepMesh(key, mesh);
        return mesh;
    } finally {
        if (isCurrent()) meshLoads.delete(key);
    }
}

async function fetchMeshAndAtlas(
    path: string,
    imageExt: 'webp' | 'png',
    q: string,
): Promise<ParsedMeshData | null> {
    const [binResp, img] = await Promise.all([
        /* no answer is a file not loaded, as an error status is: null below, asked again by mesh-load */
        fetch(`/local-assets/${path}.bin${q}`).catch(() => null),
        new Promise<HTMLImageElement | null>(resolve => {
            const el = new Image();
            el.decoding = 'async';
            el.onload = () => resolve(el);
            el.onerror = () => resolve(null);
            el.src = `/local-assets/${path}.${imageExt}${q}`;
        }),
    ]);
    if (!binResp?.ok || !img) return null;
    /* cut off part way: not loaded either */
    const bytes = await binResp.arrayBuffer().catch(() => null);
    if (!bytes) return null;
    return { ...meshBuffers(new Uint8Array(bytes)), atlasBitmap: img };
}

const VERT_SHADER = `
attribute vec3 a_pos;
attribute vec2 a_uv;
attribute vec4 a_tile;
attribute vec4 a_color;
attribute vec2 a_wrap;

uniform vec4 u_affine_ab_tx_c;
uniform vec2 u_affine_d_ty;
uniform vec2 u_view_box;
uniform vec2 u_view_pad;        // view box units added beyond each side, so a turned floor is whole (MAP-631)
uniform vec3 u_pivot_and_scale; // (pivotY, scaleUv, invDepthRange)
uniform vec4 u_angles;          // (cosYaw, sinYaw, sinPitch, cosPitch)

varying vec2 v_uv;
varying vec4 v_tile;
varying vec4 v_color;
varying vec2 v_wrap;

void main() {
  float a = u_affine_ab_tx_c.x;
  float b = u_affine_ab_tx_c.y;
  float tx = u_affine_ab_tx_c.z;
  float c = u_affine_ab_tx_c.w;
  float d = u_affine_d_ty.x;
  float ty = u_affine_d_ty.y;

  float uBase = a * a_pos.x + b * a_pos.z + tx;
  float vBase = c * a_pos.x + d * a_pos.z + ty;
  float pivotU = u_view_box.x * 0.5;
  float pivotV = u_view_box.y * 0.5;

  float du = uBase - pivotU;
  float dv = vBase - pivotV;

  float cy = u_angles.x;
  float sy = u_angles.y;
  float sp = u_angles.z;
  float cp = u_angles.w;

  float rx = du * cy + dv * sy;
  float rz = -du * sy + dv * cy;
  float hUv = (a_pos.y - u_pivot_and_scale.x) * u_pivot_and_scale.y;

  float uProj = pivotU + rx;
  float vProj = pivotV + rz * sp - hUv * cp;
  // Higher world Y / closer foreground rz -> smaller gl_Position.z so GL_LEQUAL keeps upper floors on top!
  float depthUv = -rz * cp - hUv * sp;

  float ndcX = ((uProj + u_view_pad.x) / (u_view_box.x + 2.0 * u_view_pad.x)) * 2.0 - 1.0;
  float ndcY = 1.0 - ((vProj + u_view_pad.y) / (u_view_box.y + 2.0 * u_view_pad.y)) * 2.0;
  float ndcZ = clamp(depthUv * u_pivot_and_scale.z, -0.98, 0.98);

  gl_Position = vec4(ndcX, ndcY, ndcZ, 1.0);
  v_uv = a_uv;
  v_tile = a_tile;
  v_color = a_color;
  v_wrap = a_wrap;
}
`;

export const FRAG_SHADER = `
precision highp float;

uniform sampler2D u_atlas;
uniform vec2 u_atlas_size;
uniform float u_gamma;

varying vec2 v_uv;
varying vec4 v_tile;
varying vec4 v_color;
varying vec2 v_wrap;

float wrapCoord(float t, float mode) {
  if (mode > 1.5) {
    return clamp(t, 0.01, 0.99);
  }
  if (mode > 0.5) {
    float m = mod(t, 2.0);
    if (m < 0.0) m += 2.0;
    float mir = m >= 1.0 ? (2.0 - m) : m;
    return clamp(mir, 0.01, 0.99);
  }
  float w = fract(t);
  return clamp(w, 0.01, 0.99);
}

void main() {
  float uNorm = wrapCoord(v_uv.x, v_wrap.x);
  float vNorm = wrapCoord(v_uv.y, v_wrap.y);
  vec2 px = v_tile.xy + vec2(uNorm, vNorm) * v_tile.zw;
  vec4 texel = texture2D(u_atlas, px / u_atlas_size);
  float alpha = texel.a * v_color.a;
  if (alpha < 0.12) discard;
  ${LIFT_GLSL}
  gl_FragColor = vec4(lit, alpha);
}
`;

export function compileProgram(gl: WebGLRenderingContext): WebGLProgram | null {
    const compile = (type: number, src: string) => {
        const sh = gl.createShader(type);
        if (!sh) return null;
        gl.shaderSource(sh, src);
        gl.compileShader(sh);
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
            gl.deleteShader(sh);
            return null;
        }
        return sh;
    };
    const vs = compile(gl.VERTEX_SHADER, VERT_SHADER);
    const fs = compile(gl.FRAGMENT_SHADER, FRAG_SHADER);
    if (!vs || !fs) return null;
    const prog = gl.createProgram();
    if (!prog) return null;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        gl.deleteProgram(prog);
        return null;
    }
    return prog;
}
