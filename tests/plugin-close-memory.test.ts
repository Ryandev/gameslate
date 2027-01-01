import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';

/* PLUGINLOAD-13: the memory of a closed engine is returned, in the daemon as it ships. The opener runs
 * in a child of plain `node` with no `--expose-gc` (a test with the flag passes on nothing), and the
 * process's own memory is read from inside it. */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'node_modules/.cache/mabel-close-memory');

/* the engine's own package stays in node_modules, where its `.wasm` is found */
async function bundleChild(): Promise<string> {
    const outfile = path.join(OUT_DIR, 'child.mjs');
    await build({
        entryPoints: [path.join(ROOT, 'tests/plugin-close-memory-child.ts')],
        bundle: true,
        platform: 'node',
        format: 'esm',
        outfile,
        external: ['@jitl/quickjs-wasmfile-release-sync', 'quickjs-emscripten-core'],
        /* a bundled CommonJS package (debug) asks for `require` */
        banner: {
            js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);",
        },
        logLevel: 'silent',
    });
    return outfile;
}

interface Run {
    hadGcFlag: boolean;
    baseline: number;
    open: number;
    after: number;
    states: string[];
    reopened: boolean;
}

describe('the memory of a closed engine (PLUGINLOAD-13)', () => {
    it.each([[[]], [['polled']]])(
        'PLUGINLOAD-13: plugins opened and closed in the shipped daemon, with no --expose-gc, give back their engines (child args %j)',
        async (args: string[]) => {
            const child = await bundleChild();
            const env = { ...process.env };
            delete env.NODE_OPTIONS;
            const out = execFileSync(process.execPath, [child, ...args], {
                env,
                encoding: 'utf8',
                timeout: 120_000,
            });
            const line = out.trim().split('\n').at(-1) ?? '';
            const run: Run = JSON.parse(line);
            /* shipped: no flag on the command line, so no `gc` to call */
            expect(run.hadGcFlag).toBe(false);
            expect(run.states).toEqual(Array(6).fill('described'));
            const held = run.open - run.baseline;
            fs.writeFileSync(path.join(OUT_DIR, 'last-run.json'), line);
            /* six engines of 16 MB each were there to give back (a little short for the rounding) */
            expect(held).toBeGreaterThan(80);
            /* about the closed engines' size comes back */
            expect(run.open - run.after).toBeGreaterThan(0.7 * held);
            expect(run.reopened).toBe(true);
        },
        150_000,
    );
});
