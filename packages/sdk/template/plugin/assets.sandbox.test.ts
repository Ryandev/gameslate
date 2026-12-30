import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isValidAssetOutput } from '@mabelguide/sdk';
import { buildPlugin } from '@mabelguide/sdk/build';
import { AssetSandbox, InputSet, loadQuickJs, readPluginManifest } from '@mabelguide/sdk/host';
import { expect, it } from 'vitest';
import assets from './assets.js';

/* Building the bundle and starting the sandbox ran past vitest's 5 s default under load in
 * mabelguide-n64 (2026-12-06): this test gets room for its own work. */
const BUILD_AND_SANDBOX_TIMEOUT_MS = 30_000;
/*
 * A clock that never moves: this test isn't about the sandbox's time budgets, and on the real
 * clock a load slow on a loaded machine was cut off as over its budget (2026-12-18). The core
 * holds each budget with its own test. Your extractor here must end by itself.
 */
const stillClock = (): number => 0;

/* a made-up icons.bin: no game data, just bytes this test wrote */
const syntheticIcons = () => Uint8Array.from({ length: 16 * 16 * 4 }, (_, i) => i % 251);

/* The extractor as the core runs it: bundled, in the asset sandbox, reading the player's files by
 * range (mabelguide-timesplitters2's pattern). */
it(
    'lists and builds the HUD icons in the sandbox from the files on disk',
    async () => {
        const out = fs.mkdtempSync(path.join(os.tmpdir(), '{{id}}-assets-'));
        await buildPlugin({ srcDir: path.resolve(__dirname), outDir: out, testedWith: ['test'] });
        const read = readPluginManifest(out);
        if ('problem' in read) throw new Error(read.problem);
        const assetsFile = read.manifest.assets?.file;
        if (assetsFile === undefined) throw new Error('the build made no assets bundle');

        const gameDir = fs.mkdtempSync(path.join(os.tmpdir(), '{{id}}-files-'));
        const iconsPath = path.join(gameDir, 'icons.bin');
        fs.writeFileSync(iconsPath, syntheticIcons());
        const inputs = new InputSet([iconsPath], gameDir);
        const sandbox = new AssetSandbox(await loadQuickJs(), {
            name: '{{id}}',
            code: fs.readFileSync(path.join(out, assetsFile), 'utf8'),
            inputs,
            log: () => {},
            now: stillClock,
        });
        try {
            expect(sandbox.games()).toEqual(['{{id}}-game']);
            expect(sandbox.list('{{id}}-game', 'folder').assets).toEqual([
                { id: 'icons', label: 'HUD icons' },
            ]);
            const { outputs } = sandbox.build('{{id}}-game', 'icons');
            expect(outputs.map(o => `${o.kind}:${o.id}`)).toEqual(['image:heart']);
        } finally {
            sandbox.dispose();
            inputs.close();
        }
    },
    BUILD_AND_SANDBOX_TIMEOUT_MS,
);

/* Outside the sandbox, an output straight from buildAsset is held to what the core takes. */
it('builds an icon the core takes, and says why it builds nothing from other files', () => {
    const file = (name: string, bytes: Uint8Array) => ({
        name,
        size: bytes.length,
        read: (offset: number, length: number) => bytes.slice(offset, offset + length),
    });
    const extractor = assets.extractors.get('{{id}}-game')?.();
    if (extractor === undefined) throw new Error('no extractor for the game');
    const outputs = extractor.buildAsset('icons', [file('icons.bin', syntheticIcons())]);
    expect(outputs.map(isValidAssetOutput)).toEqual([true]);
    expect(extractor.listAssets([file('icons.bin', new Uint8Array(4))], 'folder')).toEqual({
        assets: [],
        notes: ['no icons.bin of 1024 bytes or more here'],
    });
});
