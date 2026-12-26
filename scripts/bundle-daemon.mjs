import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderLicences } from '../tools/third-party-licences.mjs';
import { readRootKey } from '../tools/update-signing.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
/* the updater's root key (docs/specs/updates.md, UPDATES-07): null until the maintainer makes it;
 * anything else in the file fails the build */
const updateRootKey = readRootKey(
    fs.readFileSync(path.join(root, 'deploy/update-keys/root.json'), 'utf8'),
);
const outDir = path.join(root, 'dist');
fs.mkdirSync(outDir, { recursive: true });

/* the shipped daemon (cli/main.ts: the real OS) and, beside it, the demo's (the demo's own OS,
 * OSPROC-14/16: dist/gameslate-demo.mjs is started by tools/demo-session.mjs and listed by no
 * package) */
const bundle = (entry, outfile) =>
    esbuild.build({
        absWorkingDir: root,
        metafile: true,
        entryPoints: [path.join(root, entry)],
        outfile: path.join(outDir, outfile),
        bundle: true,
        platform: 'node',
        target: 'node20',
        format: 'esm',
        /* a crash's frames are named through this map (docs/specs/reports.md, REPORTS-17, 22): not
         * linked from the bundle, and without the sources' text */
        sourcemap: 'external',
        sourcesContent: false,
        alias: {
            '@gameslate/sdk/assets-core': path.join(root, 'packages/sdk/src/host/assets-core.ts'),
            '@gameslate/sdk/host': path.join(root, 'packages/sdk/src/host/index.ts'),
            '@gameslate/sdk/plugin': path.join(root, 'packages/sdk/src/plugin/index.ts'),
            '@gameslate/sdk': path.join(root, 'packages/sdk/src/index.ts'),
            '@gameslate/sources/consoles/n64': path.join(
                root,
                'packages/sources/src/consoles/n64.ts',
            ),
            '@gameslate/sources/consoles/psx': path.join(
                root,
                'packages/sources/src/consoles/psx.ts',
            ),
            '@gameslate/sources/consoles/ps3': path.join(
                root,
                'packages/sources/src/consoles/ps3.ts',
            ),
            '@gameslate/sources/consoles/xbox360': path.join(
                root,
                'packages/sources/src/consoles/xbox360.ts',
            ),
            '@gameslate/sources/consoles': path.join(root, 'packages/sources/src/consoles.ts'),
            '@gameslate/sources': path.join(root, 'packages/sources/src/index.ts'),
            '@gameslate/drive': path.join(root, 'packages/drive/src/index.ts'),
            /* explicit, so a Plug'n'Play manifest in a parent directory can't intercept resolution */
            zod: path.join(root, 'node_modules/zod'),
            ws: path.join(root, 'node_modules/ws'),
            debug: path.join(root, 'node_modules/debug'),
            ms: path.join(root, 'node_modules/ms'),
            /* the sandbox's engine, by file: an alias can't follow package export maps */
            'quickjs-emscripten-core': path.join(
                root,
                'node_modules/quickjs-emscripten-core/dist/index.mjs',
            ),
            '@jitl/quickjs-ffi-types': path.join(
                root,
                'node_modules/@jitl/quickjs-ffi-types/dist/index.mjs',
            ),
            '@jitl/quickjs-wasmfile-release-sync/emscripten-module': path.join(
                root,
                'node_modules/@jitl/quickjs-wasmfile-release-sync/dist/emscripten-module.mjs',
            ),
            '@jitl/quickjs-wasmfile-release-sync': path.join(
                root,
                'node_modules/@jitl/quickjs-wasmfile-release-sync/dist/index.mjs',
            ),
            /* the image writer's WebP encoder (Emscripten glue; its .wasm is copied below) */
            '@jsquash/webp/codec/enc/webp_enc_simd.js': path.join(
                root,
                'node_modules/@jsquash/webp/codec/enc/webp_enc_simd.js',
            ),
        },
        /* the plugin loader warns about plugins not tested with this version */
        define: {
            __GAMESLATE_VERSION__: JSON.stringify(version),
            __GAMESLATE_UPDATE_ROOT_KEY__: JSON.stringify(updateRootKey),
        },
        banner: {
            js: [
                '#!/usr/bin/env node',
                "import { createRequire as __gsCreateRequire } from 'node:module';",
                'const require = __gsCreateRequire(import.meta.url);',
            ].join('\n'),
        },
    });

const { metafile } = await bundle('packages/daemon/src/cli/main.ts', 'gameslate.mjs');
await bundle('tools/demo-daemon-main.ts', 'gameslate-demo.mjs');
/* the developer build for Windows PC games (WINGAME-20): started by hand with its own program list
 * and plugin folder; no package, installer or tester zip lists this file */
await bundle('tools/dev-windows-main.ts', 'gameslate-dev-windows.mjs');
/* the developer tool, apart from the bundle a player gets: no player build lists this file (release
 * packages, tester zip, installers, Windows launcher); the dev deploy to the gaming PC ships it on
 * purpose, as gs-game needs it (PRINCIPLES-14, #337) */
await bundle('packages/drive/src/index.ts', 'gameslate-drive.mjs');
fs.chmodSync(path.join(outDir, 'gameslate.mjs'), 0o755);
/* the plugin sandbox's engine; sandbox.ts looks for it next to the bundle */
fs.copyFileSync(
    path.join(root, 'node_modules/@jitl/quickjs-wasmfile-release-sync/dist/emscripten-module.wasm'),
    path.join(outDir, 'quickjs.wasm'),
);
/* the image writer's WebP encoder; assets/webp.ts looks for it next to the bundle */
fs.copyFileSync(
    path.join(root, 'node_modules/@jsquash/webp/codec/enc/webp_enc_simd.wasm'),
    path.join(outDir, 'webp_enc.wasm'),
);
/* Apache-2.0 asks that its licence travel with the code */
fs.copyFileSync(
    path.join(root, 'node_modules/@jsquash/webp/LICENSE'),
    path.join(outDir, 'webp_enc.LICENSE'),
);
fs.writeFileSync(
    path.join(outDir, 'THIRD_PARTY_LICENSES.txt'),
    renderLicences(
        'Packages bundled into gameslate.mjs, with their licences.',
        Object.keys(metafile.inputs).map(input => path.resolve(root, input)),
    ),
);
console.log('Bundled single-file daemon CLI -> dist/gameslate.mjs');
