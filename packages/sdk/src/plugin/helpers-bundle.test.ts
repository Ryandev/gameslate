import path from 'node:path';
import * as esbuild from 'esbuild';
import { describe, expect, it } from 'vitest';
import { sizeCap } from '../host/testing/size-cap.js';

/* TEMPLATE-36: a plugin that imports ordinary helpers from '@mabelguide/sdk' bundles none of zod,
 * because those helpers don't share a file with a schema. Built the way a plugin's live.js is. */
const ROOT = path.resolve(__dirname, '../../../..');
const INDEX = path.join(ROOT, 'packages/sdk/src/index.ts');

/* One helper of each kind a pack reaches for: conditions, row pins, pads, pins, status, chips.
 * A helper that later shares a file with a schema fails here, naming itself. */
const HELPERS = [
    'evaluate',
    'collectReferences',
    'createEvaluationContext',
    'findRowPin',
    'rowPinSites',
    'rowPinOrderProblems',
    'rowPinProblems',
    'PADS',
    'padButtonIds',
    'pinRuleMatchesAt',
    'isPinCollected',
    'isPinHidden',
    'findPinIcon',
    'walkthroughNow',
    'getMissionStatus',
    'getCollectibleStatus',
    'layoutSlotViews',
    'counterRowViews',
    'fillChipText',
    'getActiveChips',
];

/* the bytes all of them weigh together: only ever lowered (60,563 when written; 189,000 with zod). */
const HELPERS_BUNDLE_MAX_BYTES = 62_000;

/* Bundling takes a second or two; a loaded full check takes far more (spread-limit.test.ts). */
const BUILD_BUDGET_MS = 30_000;

async function bundleOf(names: string[]) {
    const built = await esbuild.build({
        stdin: {
            contents: [
                `import { ${names.join(', ')} } from ${JSON.stringify(INDEX)};`,
                `console.log(${names.join(', ')});`,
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
    const zodFiles = Object.entries(out.inputs)
        .filter(
            ([file, { bytesInOutput }]) => file.includes('node_modules/zod/') && bytesInOutput > 0,
        )
        .map(([file]) => file);
    const bytes = built.outputFiles.reduce((sum, f) => sum + f.contents.byteLength, 0);
    const text = built.outputFiles.map(f => f.text).join('');
    const sdkFiles = Object.entries(out.inputs)
        .filter(
            ([file, { bytesInOutput }]) => file.startsWith('packages/sdk/') && bytesInOutput > 0,
        )
        .map(([file]) => file);
    return { zodFiles, bytes, text, sdkFiles };
}

describe('the sdk helpers a plugin imports', { timeout: BUILD_BUDGET_MS }, () => {
    it.each(HELPERS)('%s bundles with none of zod in it (TEMPLATE-36)', async name => {
        const { zodFiles, sdkFiles } = await bundleOf([name]);
        expect(zodFiles, `built from: ${sdkFiles.join(', ')}`).toEqual([]);
    });

    it('all together stay under a size cap, which only goes down (TEMPLATE-36)', async () => {
        const { bytes, text } = await bundleOf(HELPERS);
        expect(bytes).toBeLessThanOrEqual(sizeCap(text, HELPERS_BUNDLE_MAX_BYTES));
    });
});
