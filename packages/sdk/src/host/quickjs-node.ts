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

/** The QuickJS engine: the copy next to the daemon's bundle, else the installed package's. */
export async function loadQuickJs(): Promise<QuickJSWASMModule> {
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
    const wasmBinary = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    return newQuickJSWASMModuleFromVariant(newVariant(releaseSync, { wasmBinary }));
}
