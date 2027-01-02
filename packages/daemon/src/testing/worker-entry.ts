import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { guard } from '@mabelguide/sdk';

const repo = path.resolve(import.meta.dirname, '../../../..');
const plugins = path.join(repo, 'packages/daemon/src/plugins');

/** The daemon's entry as far as its plugin threads go, bundled as the daemon is, with the engine's file beside it
 * as the bundle has it: what `new Worker(entry)` runs in the tests of the plugin threads (PLUGINLOAD-43, 45). */
export async function bundledWorkerEntry(folder: string): Promise<string> {
    const outfile = path.join(folder, 'entry.mjs');
    const quoted = (file: string) => JSON.stringify(path.join(plugins, file));
    const built = await esbuild.build({
        stdin: {
            contents: `import { workerData } from 'node:worker_threads';
import { isInstallCheckWorker, runInstallCheckWorker } from ${quoted('install-check-worker.ts')};
import { isOpenPluginWorker, runOpenPluginWorker } from ${quoted('open-plugin-worker.ts')};
if (isInstallCheckWorker(workerData)) await runInstallCheckWorker();
else if (isOpenPluginWorker(workerData)) await runOpenPluginWorker();`,
            resolveDir: import.meta.dirname,
            loader: 'ts',
        },
        outfile,
        bundle: true,
        platform: 'node',
        format: 'esm',
        external: ['koffi'],
        banner: {
            js: "import { createRequire as requireFrom } from 'node:module'; const require = requireFrom(import.meta.url);",
        },
        alias: {
            '@mabelguide/sdk/assets-core': path.join(repo, 'packages/sdk/src/host/assets-core.ts'),
            '@mabelguide/sdk/host': path.join(repo, 'packages/sdk/src/host/index.ts'),
            '@mabelguide/sdk/plugin': path.join(repo, 'packages/sdk/src/plugin/index.ts'),
            '@mabelguide/sdk': path.join(repo, 'packages/sdk/src/index.ts'),
            '@mabelguide/sources': path.join(repo, 'packages/sources/src/index.ts'),
        },
    });
    guard(built.errors.length === 0, 'the entry did not bundle');
    fs.copyFileSync(
        path.join(
            repo,
            'node_modules/@jitl/quickjs-wasmfile-release-sync/dist/emscripten-module.wasm',
        ),
        path.join(folder, 'quickjs.wasm'),
    );
    return outfile;
}
