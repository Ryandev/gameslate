import debug from 'debug';
import type { MapLayer } from '@mabelguide/sdk';
import type { Camera3DAngles } from './map-projection.js';
import { gammaFor, magFilterFor } from './mesh-look.js';
import { compileProgram, withoutIndices, type ParsedMeshData } from './mesh-gl.js';
import { turnPadding, type TurnPadding } from './mesh-turn.js';

const log = debug('mabel:map');

/*
 * Drawing a local-assets room mesh with WebGL: the GL objects for one canvas, uploading a layer's
 * mesh and atlas, and one frame. The vertex layout and uniforms match the shaders in mesh-gl.ts.
 */

export interface MeshGl {
    gl: WebGLRenderingContext;
    prog: WebGLProgram;
    vbo: WebGLBuffer;
    /** the index buffer of a GS3D version 2 mesh */
    ibo: WebGLBuffer;
    /** how the loaded mesh is indexed: not at all (version 1), or 16 or 32 bits an index */
    indexType: 'UNSIGNED_SHORT' | 'UNSIGNED_INT' | null;
    tex: WebGLTexture;
    loadedKey: string;
    /* what each pass draws: vertices, or indices when indexType is set */
    opaqueVerts: number;
    xluVerts: number;
    atlasW: number;
    atlasH: number;
}

export interface MeshView {
    layer: MapLayer;
    vbW: number;
    vbH: number;
    angles: Camera3DAngles;
    pivotY: number;
    /** a flat textured mesh in Render or Hybrid: lighter and sharp close up (MAP-216) */
    lifted?: boolean;
}

const MAX_DPR = 2;
const MIN_CANVAS_PX = 256;
const MAX_CANVAS_PX = 2048;
const FALLBACK_CSS_PX = 600;
const DEFAULT_ATLAS_PX = 1024;
/* Flatter than this the mesh reads as a smear; the shader is clamped to it. */
const MIN_PITCH_DEG = 25;
const MAX_PITCH_DEG = 90;
/* Depth is normalised by the viewBox's larger side, but never by less than this (viewBox units). */
const MIN_DEPTH_SPAN = 1200;
/* Bytes per vertex: pos f32×3, uv f32×2, tile u16×4, colour u8×4, wrap u8×2 (+2 padding). */
const VERTEX_STRIDE_BYTES = 36;
const VERTEX_ATTRIBS = [
    { name: 'a_pos', size: 3, type: 'FLOAT', normalized: false, offset: 0 },
    { name: 'a_uv', size: 2, type: 'FLOAT', normalized: false, offset: 12 },
    { name: 'a_tile', size: 4, type: 'UNSIGNED_SHORT', normalized: false, offset: 20 },
    { name: 'a_color', size: 4, type: 'UNSIGNED_BYTE', normalized: true, offset: 28 },
    { name: 'a_wrap', size: 2, type: 'UNSIGNED_BYTE', normalized: false, offset: 32 },
] as const;

/** GL objects for the canvas, or which of WebGL and the shader the device refused. */
export function createMeshGl(
    canvas: HTMLCanvasElement,
): MeshGl | { refused: 'no-context' | 'no-shader' } {
    const opts: WebGLContextAttributes = { antialias: true, alpha: true };
    const gl = canvas.getContext('webgl2', opts) ?? canvas.getContext('webgl', opts);
    if (!gl) return { refused: 'no-context' };
    const prog = compileProgram(gl);
    const vbo = gl.createBuffer();
    const ibo = gl.createBuffer();
    const tex = gl.createTexture();
    if (!prog || !vbo || !ibo || !tex) return { refused: 'no-shader' };
    return {
        gl,
        prog,
        vbo,
        ibo,
        indexType: null,
        tex,
        loadedKey: '',
        opaqueVerts: 0,
        xluVerts: 0,
        atlasW: DEFAULT_ATLAS_PX,
        atlasH: DEFAULT_ATLAS_PX,
    };
}

export function deleteMeshGl(st: MeshGl): void {
    st.gl.deleteBuffer(st.vbo);
    st.gl.deleteBuffer(st.ibo);
    st.gl.deleteTexture(st.tex);
    st.gl.deleteProgram(st.prog);
}

/* 32-bit indices are core in WebGL 2 and an extension in WebGL 1 */
function takes32BitIndices(gl: WebGLRenderingContext): boolean {
    const gl2 =
        typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
    return gl2 || gl.getExtension('OES_element_index_uint') !== null;
}

export function uploadMesh(st: MeshGl, mesh: ParsedMeshData, key: string): void {
    const { gl } = st;
    /* a GL that can't take 32-bit indices gets the vertices written out per index instead */
    const data =
        mesh.indices instanceof Uint32Array && !takes32BitIndices(gl) ? withoutIndices(mesh) : mesh;
    gl.bindBuffer(gl.ARRAY_BUFFER, st.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data.rawBuffer, gl.STATIC_DRAW);
    st.indexType = null;
    if (data.indices) {
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, st.ibo);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data.indices, gl.STATIC_DRAW);
        st.indexType = data.indices instanceof Uint32Array ? 'UNSIGNED_INT' : 'UNSIGNED_SHORT';
    }
    gl.bindTexture(gl.TEXTURE_2D, st.tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, data.atlasBitmap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    st.loadedKey = key;
    st.opaqueVerts = data.opaqueVerts;
    st.xluVerts = data.xluVerts;
    st.atlasW = data.atlasBitmap.naturalWidth || DEFAULT_ATLAS_PX;
    st.atlasH = data.atlasBitmap.naturalHeight || DEFAULT_ATLAS_PX;
}

/** Forget the uploaded mesh, so a new layer never draws under the old layer's buffers. */
export function clearMesh(st: MeshGl): void {
    st.opaqueVerts = 0;
    st.xluVerts = 0;
}

const canvasPx = (cssPx: number, dpr: number) =>
    Math.max(MIN_CANVAS_PX, Math.min(MAX_CANVAS_PX, Math.round((cssPx || FALLBACK_CSS_PX) * dpr)));

/* The backing store follows the element's CSS size (capped), so the mesh stays sharp. */
function fitCanvas(canvas: HTMLCanvasElement): void {
    const dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
    const w = canvasPx(canvas.clientWidth, dpr);
    const h = canvasPx(canvas.clientHeight, dpr);
    if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
    }
}

/* A turned floor's corners leave the box it filled straight, and a canvas cuts what leaves it: the
 * canvas grows by the turn's padding on each side, around the same middle (MAP-631). Straight, it is
 * the box and no larger. Returns the padding in force. */
function padCanvas(canvas: HTMLCanvasElement, view: MeshView): TurnPadding {
    const parent = canvas.parentElement;
    if (!parent) return { x: 0, y: 0 };
    const pad = turnPadding(view.vbW, view.vbH, view.angles.yawDeg, view.angles.pitchDeg);
    /* percentages of the box, so a resized box (a turned iPad, a panel beside the map) moves the
     * canvas with it and the watcher on the canvas fires: pixels measured now would go stale */
    const { style } = canvas;
    style.position = pad.x + pad.y > 0 ? 'relative' : '';
    style.left = pad.x > 0 ? `${-100 * pad.x}%` : '';
    style.top = pad.y > 0 ? `${-100 * pad.y}%` : '';
    style.width = pad.x > 0 ? `${100 * (1 + 2 * pad.x)}%` : '';
    style.height = pad.y > 0 ? `${100 * (1 + 2 * pad.y)}%` : '';
    return pad;
}

function bindVertexAttribs(st: MeshGl): void {
    const { gl, prog } = st;
    gl.bindBuffer(gl.ARRAY_BUFFER, st.vbo);
    if (st.indexType) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, st.ibo);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, st.tex);
    for (const a of VERTEX_ATTRIBS) {
        const loc = gl.getAttribLocation(prog, a.name);
        if (loc < 0) continue;
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(
            loc,
            a.size,
            gl[a.type],
            a.normalized,
            VERTEX_STRIDE_BYTES,
            a.offset,
        );
    }
}

function setViewUniforms(st: MeshGl, view: MeshView, pad: TurnPadding): void {
    const { gl, prog } = st;
    const u = (name: string) => gl.getUniformLocation(prog, name);
    const [a, b, tx, c, d, ty] = view.layer.affine;
    const scaleUv = Math.hypot(a, c) || Math.hypot(b, d) || 0.25;
    const yawRad = (view.angles.yawDeg * Math.PI) / 180;
    const pitchDeg = Math.max(MIN_PITCH_DEG, Math.min(MAX_PITCH_DEG, view.angles.pitchDeg));
    const pitchRad = (pitchDeg * Math.PI) / 180;
    gl.uniform4f(u('u_affine_ab_tx_c'), a, b, tx, c);
    gl.uniform2f(u('u_affine_d_ty'), d, ty);
    gl.uniform2f(u('u_view_box'), view.vbW, view.vbH);
    gl.uniform2f(u('u_view_pad'), view.vbW * pad.x, view.vbH * pad.y);
    gl.uniform3f(
        u('u_pivot_and_scale'),
        view.pivotY,
        scaleUv,
        1.0 / Math.max(view.vbW, view.vbH, MIN_DEPTH_SPAN),
    );
    gl.uniform4f(
        u('u_angles'),
        Math.cos(yawRad),
        Math.sin(yawRad),
        Math.sin(pitchRad),
        Math.cos(pitchRad),
    );
    gl.uniform1f(u('u_gamma'), gammaFor(view.lifted === true));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl[magFilterFor(view.lifted === true)]);
    gl.uniform1i(u('u_atlas'), 0);
    gl.uniform2f(u('u_atlas_size'), st.atlasW, st.atlasH);
}

/* One pass: `count` vertices from `first`, or `count` indices from the `first`th (a version 2 mesh). */
function drawPass(st: MeshGl, first: number, count: number): void {
    const { gl } = st;
    if (!st.indexType) {
        gl.drawArrays(gl.TRIANGLES, first, count);
        return;
    }
    const width = st.indexType === 'UNSIGNED_INT' ? 4 : 2;
    gl.drawElements(gl.TRIANGLES, count, gl[st.indexType], first * width);
}

/* Opaque triangles with depth writes, then translucent ones blended over them without. */
function drawPasses(st: MeshGl): void {
    const { gl } = st;
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    if (st.opaqueVerts > 0) drawPass(st, 0, st.opaqueVerts);
    if (st.xluVerts > 0) {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        drawPass(st, st.opaqueVerts, st.xluVerts);
        gl.depthMask(true);
        gl.disable(gl.BLEND);
    }
}

/* Clear to transparent: the map's own background (the game's theme, dark) shows behind the mesh.
 * A fixed paper colour turned the tilted view white on a dark theme. */
function clearToBackground(gl: WebGLRenderingContext): void {
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
}

/** One frame; with nothing loaded for the layer (yet) it clears rather than keep the last image. */
export function drawMesh(st: MeshGl, canvas: HTMLCanvasElement, view: MeshView): void {
    if (st.opaqueVerts + st.xluVerts === 0) {
        clearToBackground(st.gl);
        return;
    }
    const pad = padCanvas(canvas, view);
    fitCanvas(canvas);
    st.gl.viewport(0, 0, canvas.width, canvas.height);
    clearToBackground(st.gl);
    st.gl.useProgram(st.prog);
    bindVertexAttribs(st);
    setViewUniforms(st, view, pad);
    drawPasses(st);
}

/**
 * Runs a floor's upload and first frame, and says what the device refused of it: the picture or
 * the vertices thrown back, or an error it only sets a flag for. Asked once a load, never each
 * frame, for reading the flag waits for the card. A lost context is `whenContextLost`'s.
 */
export function findDrawFault(
    st: MeshGl,
    uploadAndDraw: () => void,
): 'upload-refused' | 'gl-error' | null {
    try {
        uploadAndDraw();
    } catch (e) {
        /* Recovered: the Map says the device can't draw this, and the PC's problem log says why */
        log('mesh upload refused: %O', e);
        return 'upload-refused';
    }
    if (st.gl.isContextLost()) return null;
    const error = st.gl.getError();
    if (error === st.gl.NO_ERROR) return null;
    log('mesh draw set GL error %d', error);
    return 'gl-error';
}
