/*
 * The part of @jsquash/webp's Emscripten glue the WebP writer uses. The package's own types lean
 * on a global `EmscriptenWasm` namespace they never load, so they resolve to errors; this states
 * the factory's actual shape (codec/enc/webp_enc.d.ts, EncodeOptions in meta.d.ts).
 */
declare module '@jsquash/webp/codec/enc/webp_enc_simd.js' {
    interface WebPModule {
        encode(
            data: Uint8Array,
            width: number,
            height: number,
            options: Record<string, number>,
        ): Uint8Array | null;
    }
    const factory: (opts: {
        noInitialRun: boolean;
        instantiateWasm: (
            imports: WebAssembly.Imports,
            done: (instance: WebAssembly.Instance) => void,
        ) => WebAssembly.Exports;
    }) => Promise<WebPModule>;
    export default factory;
}
