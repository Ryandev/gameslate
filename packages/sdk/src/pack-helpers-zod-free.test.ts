import path from 'node:path';
import * as esbuild from 'esbuild';
import { describe, expect, it } from 'vitest';
import * as sdk from './index.js';

/* TEMPLATE-34: a pack that uses only the sdk's helpers and types has no zod in its live.js.
 *
 * The bundle is built the way a plugin's live.js is (neutral platform, one iife, es2022) from a script
 * importing EVERY function the index exports that is not in NEEDS_ZOD. The list is read from the
 * package's real exports, never written out, so a new helper is in it the day it is exported.
 *
 * A helper added in a module that builds a schema (a top-level `z.object(...)` cannot be proved free of
 * side effects, so the bundler keeps the schema and zod with it) fails the first test, which names it.
 * Fix: put the schema in the module's `<name>-schema.ts` (which imports nothing back but types) and
 * keep the helper where it is. Put it in NEEDS_ZOD only when it really runs a schema, with why. */
const ROOT = path.resolve(__dirname, '../../..');
const INDEX = path.join(ROOT, 'packages/sdk/src/index.ts');

/* Functions that run a schema (parse with it, build one, or sit in the game-support tooling whose
 * files were schema files before this split), so they bring zod. Only ever shrinks: the second test
 * fails on an entry that no longer pulls zod. */
const SUPPORT_TOOLING =
    'game-support tooling (the README table, its counts and lists) in a file that was always a schema file; runs in the host and the CLI, never in a pack';
const NEEDS_ZOD: Readonly<Record<string, string>> = {
    withAppGiven: SUPPORT_TOOLING,
    featureProblems: SUPPORT_TOOLING,
    isMoreThan: SUPPORT_TOOLING,
    markForCount: SUPPORT_TOOLING,
    countText: SUPPORT_TOOLING,
    countProblem: SUPPORT_TOOLING,
    countFullList: SUPPORT_TOOLING,
    compareWithFullCount: SUPPORT_TOOLING,
    openFeatures: SUPPORT_TOOLING,
    openListLines: SUPPORT_TOOLING,
    parseGameSupportReadme: 'parses the README front matter with the support file schema',
    parseSupportFile: 'parses a support.json with SupportFileSchema',
    fileFromSupport: 'builds a support file and checks it with SupportFileSchema',
    builtAssetProblems:
        "checks a build's assets with the asset schemas (the host, when a plugin is read)",
    isValidAssetOutput: "checks an extractor's output with AssetOutputSchema (the host)",
    checkCatalogue: 'parses a catalogue with CatalogueSchema (the host, `mabel-plugin validate`)',
    plainText: 'builds a zod string schema for the manifest credits',
    shownCredits: 'reads credits with the credits schema (the host, for the plugin page)',
    shownAuthor: 'reads an author with the credits schema (the host, for the plugin page)',
    minSdkProblem: "parses a plugin's minSdk with the manifest schema (the host, at install)",
    minSdkProblemOfRaw:
        "parses a raw manifest's minSdk with the manifest schema (the host, at install)",
    compareVersions:
        'parses both versions with PluginVersionSchema (the host, at install and update)',
    worksWhere: "reads a program's systems with its schema (the host, at install)",
    schemaPathShape:
        'walks a zod schema to say what a path of it holds (problem reports, in the host)',
    usesRetiredPinFields:
        'reads a registry with the registry schemas (the host, when a plugin is read)',
    diffGameState: 'derives its compared fields from GameStateSchema (the daemon, per sample)',
    boundedId: 'builds a zod string schema',
    boundedText: 'builds a zod string schema',
    boundedRecord: 'builds a zod record schema',
    readUnityPlaces: "reads a Unity game's places with the Mono schemas (the host)",
};

/* Bundling takes a fraction of a second each; a loaded full check takes far more (spread-limit.test.ts). */
const BUILD_BUDGET_MS = 120_000;
/* the bytes the bundle of every pack-facing helper may weigh: only ever lowered (measured when it
 * was written: 330,515 bytes, against 646,726 before the split). */
const HELPERS_BUNDLE_MAX_BYTES = 331_000;

async function bundleOf(names: readonly string[]) {
    const built = await esbuild.build({
        stdin: {
            contents: [
                `import { ${names.join(', ')} } from ${JSON.stringify(INDEX)};`,
                `globalThis.kept = [${names.join(', ')}];`,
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
    const zod = inputs.filter(i => i.file.includes('node_modules/zod/'));
    return { bytes, inputs, zod };
}

const functionNames = Object.entries(sdk)
    .filter(([, value]) => typeof value === 'function')
    .map(([name]) => name)
    .sort();
const packFacing = functionNames.filter(name => !(name in NEEDS_ZOD));

describe('the sdk helpers a pack may use', { timeout: BUILD_BUDGET_MS }, () => {
    it('finds the functions it is about (the list is read, not written)', () => {
        expect(functionNames.length).toBeGreaterThan(150);
        expect(packFacing).toContain('evaluate');
    });

    it('bundles with none of zod in it (TEMPLATE-34)', async () => {
        const { zod } = await bundleOf(packFacing);
        if (zod.length === 0) return;
        /* name the functions that bring it, each on its own */
        const offenders: string[] = [];
        for (const name of packFacing) {
            if ((await bundleOf([name])).zod.length > 0) offenders.push(name);
        }
        expect(
            offenders,
            'these helpers bring zod: move the schema out of their module (see the top of this test)',
        ).toEqual([]);
        expect(zod.map(i => i.file)).toEqual([]);
    });

    it('stays under its size cap, which only goes down (TEMPLATE-34)', async () => {
        const { bytes, inputs } = await bundleOf(packFacing);
        const biggest = [...inputs]
            .sort((a, b) => b.bytesInOutput - a.bytesInOutput)
            .slice(0, 5)
            .map(i => `${i.file}: ${i.bytesInOutput}`);
        expect(bytes, `the largest inputs:\n${biggest.join('\n')}`).toBeLessThanOrEqual(
            HELPERS_BUNDLE_MAX_BYTES,
        );
    });

    it('lists only functions that still bring zod, so the list only shrinks (TEMPLATE-34)', async () => {
        const stale: string[] = [];
        for (const name of Object.keys(NEEDS_ZOD)) {
            if (!functionNames.includes(name))
                stale.push(`${name}: no longer an exported function`);
            else if ((await bundleOf([name])).zod.length === 0)
                stale.push(`${name}: brings no zod now, take it off the list`);
        }
        expect(stale).toEqual([]);
    });
});
