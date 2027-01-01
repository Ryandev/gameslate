import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import releaseSync from '@jitl/quickjs-wasmfile-release-sync';
import {
    newQuickJSWASMModuleFromVariant,
    newVariant,
    type QuickJSWASMModule,
} from 'quickjs-emscripten-core';

const WASM_FILE = 'quickjs.wasm';

/* The engine's bytes, read once: every open makes a module of its own from them (PLUGINLOAD-15), so
 * an open does not read the file again. */
let engineBytes: ArrayBuffer | null = null;

function readEngineBytes(): ArrayBuffer {
    if (engineBytes) return engineBytes;
    const here = path.dirname(fileURLToPath(import.meta.url));
    const bundled = path.join(here, WASM_FILE);
    const file = fs.existsSync(bundled)
        ? bundled
        : path.join(
              path.dirname(
                  createRequire(import.meta.url).resolve(
                      '@jitl/quickjs-wasmfile-release-sync/package.json',
                  ),
              ),
              'dist/emscripten-module.wasm',
          );
    const bytes = fs.readFileSync(file);
    engineBytes = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    return engineBytes;
}

/** The most WebAssembly memory a live plugin's engine may have: the runtime's heap is capped at
 * 32 MB (`SANDBOX_LIMITS.memoryBytes`), and the engine's own memory holds that and what the engine
 * keeps beside it. The maintainer raised it from 64 MB "for now" (2027-01-01, PLUGINLOAD-35): PlayStation,
 * with 21 games in one file, needs 64. Lower it again once each of its games has a file of its own
 * (#1249, #1428). */
export const LIVE_ENGINE_MAX_BYTES = 80 * 1024 * 1024;

/* the pages the engine's build starts with (16 MB): a memory handed in must start there */
const ENGINE_INITIAL_PAGES = 256;
const PAGE_BYTES = 65_536;

/** A QuickJS engine: the copy next to the daemon's bundle, else the installed package's. Each call
 * makes a module with a WebAssembly memory of its own, which is freed once nothing refers to it
 * (a memory never shrinks, so one shared by every plugin could not be given back: PLUGINLOAD-14).
 * With `maxBytes` the memory may not grow past it (PLUGINLOAD-15); without, it grows as the engine
 * asks, which asset jobs need. */
export async function loadQuickJs(opts: { maxBytes?: number } = {}): Promise<QuickJSWASMModule> {
    const wasmBinary = readEngineBytes();
    const wasmMemory =
        opts.maxBytes === undefined
            ? undefined
            : new WebAssembly.Memory({
                  initial: ENGINE_INITIAL_PAGES,
                  maximum: Math.ceil(opts.maxBytes / PAGE_BYTES),
              });
    return newQuickJSWASMModuleFromVariant(
        newVariant(releaseSync, { wasmBinary, ...(wasmMemory ? { wasmMemory } : {}) }),
    );
}
