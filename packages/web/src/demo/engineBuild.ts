/*
 * The one engine build the page reads: the sha256 of its wasm and of its JS glue (the glue runs in
 * the page's origin, so it is pinned as the wasm is). The engine job fails when the build is not
 * this (`tools/demo-engine/PINNED` holds the same two hashes; a test holds the two equal), so a
 * changed engine is a visible edit of both, and the plugin's memory layout (verified against
 * exactly this build) is never applied to another.
 */
export interface EnginePin {
    wasmSha256: string;
    jsSha256: string;
}

export const ENGINE_PIN: EnginePin = {
    wasmSha256: 'd7571049a9455d37f275caf452832f9fee9fc7d7802128c2beffe7d9011eb2ce',
    jsSha256: 'c55408c9b1c8b801bfca071c211d902ea2450b116729263d5f13725028a05f74',
};
