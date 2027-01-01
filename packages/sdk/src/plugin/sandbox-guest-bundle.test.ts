import path from 'node:path';
import * as esbuild from 'esbuild';
import { describe, expect, it } from 'vitest';
import { sizeCap } from '../host/testing/size-cap.js';

/* TEMPLATE-31 and TEMPLATE-32: what a plugin that only calls `exposeToHost` weighs in the sandbox.
 * The bundle is built the way a plugin's live.js is (neutral platform, one iife, es2022). */
const ROOT = path.resolve(__dirname, '../../../..');
const GUEST = path.join(ROOT, 'packages/sdk/src/plugin/index.ts');

/* the bytes the bundle may weigh: only ever lowered (TEMPLATE-32). A plugin that adds nothing weighs
 * 16,654 (253,186 while the guest held zod); an sdk module the guest reaches for nothing shows here first. */
const GUEST_BUNDLE_MAX_BYTES = 16_700;

/* Bundling takes a second or two; a loaded full check takes far more (spread-limit.test.ts). */
const BUILD_BUDGET_MS = 30_000;

async function bundleOfGuest(pluginCode = '') {
    const built = await esbuild.build({
        stdin: {
            contents: [
                `import { exposeToHost } from ${JSON.stringify(GUEST)};`,
                'exposeToHost({ id: "x", packs: [], sources: [] });',
                pluginCode,
            ].join('\n'),
            resolveDir: ROOT,
            loader: 'ts',
        },
        bundle: true,
        write: false,
        metafile: true,
        platform: 'neutral',
        format: 'iife',
        target: 'es2022',
        mainFields: ['module', 'main'],
        logLevel: 'silent',
    });
    const out = Object.values(built.metafile.outputs)[0];
    if (!out) throw new Error('esbuild made no output');
    const inputs = Object.entries(out.inputs).map(([file, { bytesInOutput }]) => ({
        file,
        bytesInOutput,
    }));
    const bytes = built.outputFiles.reduce((sum, f) => sum + f.contents.byteLength, 0);
    return { inputs, bytes, text: built.outputFiles.map(f => f.text).join('') };
}

describe('the sandbox guest on its own', { timeout: BUILD_BUDGET_MS }, () => {
    it('bundles with none of zod in it (TEMPLATE-31)', async () => {
        const { inputs } = await bundleOfGuest();
        const zod = inputs.filter(i => i.file.includes('node_modules/zod/'));
        expect(zod.map(i => i.file)).toEqual([]);
    });

    it('leaves a plugin that uses zod itself its own, once (TEMPLATE-31)', async () => {
        const { inputs } = await bundleOfGuest(
            'import { z } from "zod"; console.log(z.string().parse("x"));',
        );
        const zodFiles = inputs.filter(i => i.file.includes('node_modules/zod/'));
        expect(zodFiles.length).toBeGreaterThan(0);
        expect(new Set(zodFiles.map(i => i.file)).size).toBe(zodFiles.length);
    });

    it('stays under its size cap, which only goes down (TEMPLATE-32)', async () => {
        const { bytes, inputs, text } = await bundleOfGuest();
        const biggest = [...inputs]
            .sort((a, b) => b.bytesInOutput - a.bytesInOutput)
            .slice(0, 5)
            .map(i => `${i.file}: ${i.bytesInOutput}`);
        expect(bytes, `the largest inputs:\n${biggest.join('\n')}`).toBeLessThanOrEqual(
            sizeCap(text, GUEST_BUNDLE_MAX_BYTES),
        );
    });
});
