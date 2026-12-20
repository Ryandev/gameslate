/*
 * Locally extracted 3D floor meshes (GS3D .bin + texture atlas .webp, never committed): loading with
 * a small memory cache, and the WebGL program that draws them with map-projection.ts's maths.
 */

export interface ParsedMeshData {
    opaqueVerts: number;
    xluVerts: number;
    centerY: number;
    rawBuffer: ArrayBuffer;
    atlasBitmap: HTMLImageElement;
}

const meshMemCache = new Map<string, ParsedMeshData>();

export async function loadMeshAndAtlas(
    gameId: string,
    layerId: string,
    assetRev = '',
    imageExt: 'webp' | 'png' = 'webp',
): Promise<ParsedMeshData | null> {
    const key = `${gameId}:${layerId}:${assetRev}:${imageExt}`;
    // Revision query busts device caches after the user re-extracts renders on the PC
    const q = assetRev ? `?r=${assetRev}` : '';
    const cached = meshMemCache.get(key);
    if (cached) return cached;

    const [binResp, img] = await Promise.all([
        fetch(`/local-assets/${gameId}/meshes/${layerId}.bin${q}`),
        new Promise<HTMLImageElement | null>(resolve => {
            const el = new Image();
            el.decoding = 'async';
            el.onload = () => resolve(el);
            el.onerror = () => resolve(null);
            el.src = `/local-assets/${gameId}/meshes/${layerId}.${imageExt}${q}`;
        }),
    ]);
    if (!binResp.ok || !img) return null;
    const buf = await binResp.arrayBuffer();
    if (buf.byteLength < 32) return null;
    const dv = new DataView(buf);
    const magic =
        String.fromCharCode(dv.getUint8(0)) +
        String.fromCharCode(dv.getUint8(1)) +
        String.fromCharCode(dv.getUint8(2)) +
        String.fromCharCode(dv.getUint8(3));
    if (magic !== 'GS3D') return null;
    const opaqueVerts = dv.getUint32(8, true);
    const xluVerts = dv.getUint32(12, true);
    const centerY = dv.getFloat32(20, true);
    if (32 + (opaqueVerts + xluVerts) * 36 > buf.byteLength) return null;

    const entry: ParsedMeshData = {
        opaqueVerts,
        xluVerts,
        centerY,
        rawBuffer: buf.slice(32),
        atlasBitmap: img,
    };
    if (meshMemCache.size > 12) {
        const oldest = meshMemCache.keys().next().value;
        if (oldest) meshMemCache.delete(oldest);
    }
    meshMemCache.set(key, entry);
    return entry;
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

  float ndcX = (uProj / u_view_box.x) * 2.0 - 1.0;
  float ndcY = 1.0 - (vProj / u_view_box.y) * 2.0;
  float ndcZ = clamp(depthUv * u_pivot_and_scale.z, -0.98, 0.98);

  gl_Position = vec4(ndcX, ndcY, ndcZ, 1.0);
  v_uv = a_uv;
  v_tile = a_tile;
  v_color = a_color;
  v_wrap = a_wrap;
}
`;

const FRAG_SHADER = `
precision highp float;

uniform sampler2D u_atlas;
uniform vec2 u_atlas_size;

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
  gl_FragColor = vec4(texel.rgb * v_color.rgb, alpha);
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
