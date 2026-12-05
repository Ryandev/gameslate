import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { packViewsFor, type GameState } from '@gameslate/sdk';
import { loadQuickJs } from '@gameslate/sdk/host';
import { zipSync } from 'fflate';
import { beforeAll, describe, expect, it } from 'vitest';
import { runAssetJob } from '../packages/daemon/src/assets/job.js';
import { loadWebpEncoder } from '../packages/daemon/src/assets/webp.js';
import twoShipPack from '../games/2ship2harkinian/pack.js';
import { loadPlugins, type LoadedPlugins } from '../packages/daemon/src/plugin-loader.js';

/*
 * The plugins built from games/plugins/, as `yarn build` builds them, running in the sandbox: they
 * must decide exactly what the same code does natively. (Doom lives in gameslate-idtech1, whose
 * CI checks its own outputs; the core installs its release.)
 */

const ROOT = path.resolve(__dirname, '..');
const PLUGINS = ['perfect-dark', 'shipofharkinian', 'timesplitters-2'];
let loaded: LoadedPlugins;
const lines: string[] = [];

beforeAll(() => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-sandbox-plugins-'));
    execFileSync(
        process.execPath,
        [path.join(ROOT, 'scripts/bundle-plugins.mjs'), '--out', out, ...PLUGINS],
        { stdio: 'pipe' },
    );
    return loadPlugins([out], { coreVersion: 'test', log: l => lines.push(l) }).then(l => {
        loaded = l;
    });
}, 60_000);

describe('plugins in the sandbox', () => {
    it('loads every plugin, refusing nothing', () => {
        expect(loaded.plugins.map(p => p.manifest.id).sort()).toEqual(PLUGINS);
        expect(lines.filter(l => l.includes('refused'))).toEqual([]);
    });

    it("computes Majora's Mask views exactly as the native pack does", () => {
        const pack = loaded.packs.find(p => p.id === '2ship2harkinian');
        const state: GameState = {
            phase: 'in_stage',
            provenance: { source: 'ram', asOf: 0 },
            locationId: 'clock_town',
            position: null,
            inventory: [],
            objectives: {},
            flags: {},
            difficulty: 'day_2',
            counters: { clockMinutes: 600, heartContainers: 5 },
        };
        expect(pack && packViewsFor(pack, state)).toEqual(packViewsFor(twoShipPack, state));
        const views = pack && packViewsFor(pack, state);
        expect(views?.statusStrip).not.toBeNull();
        expect(views?.timelines.length).toBeGreaterThan(0);
    });

    /* The asset code's own environment: QuickJS has no TextDecoder or TextEncoder (the archive
     * reader used them and failed only there). */
    it("builds Majora's Mask item icons from an archive, as WebP", async () => {
        const asset = loaded.assets.get('2ship2harkinian');
        if (!asset) throw new Error('no asset code for 2ship2harkinian');
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-zelda-icons-'));
        const archive = path.join(dir, 'mm.o2r');
        fs.writeFileSync(archive, zipSync({ 'icon_item_static_yar/gItemIconBowTex': otex32() }));
        const out = path.join(dir, 'out');
        const [quickJs, webp] = await Promise.all([loadQuickJs(), loadWebpEncoder()]);
        const failures: string[] = [];
        const result = await runAssetJob(
            quickJs,
            {
                coreVersion: 'test',
                ...asset,
                gameId: '2ship2harkinian',
                inputs: [archive],
                pick: 'files',
                outDir: out,
            },
            {
                onEvent: e => {
                    if (e.kind === 'failed') failures.push(e.error);
                },
                isCancelled: () => false,
                log: () => undefined,
            },
            { webp },
        );
        expect(failures).toEqual([]);
        /* every asset builds (the actor tokens find no models in this archive and write nothing) */
        expect(result.failed).toBe(0);
        const icon = fs.readFileSync(path.join(out, 'icons/heros_bow.webp'));
        expect(icon.subarray(8, 12).toString()).toBe('WEBP');
        expect(
            JSON.parse(fs.readFileSync(path.join(out, 'assets-manifest.json'), 'utf8')),
        ).toMatchObject({ icons: ['heros_bow'], imageExt: 'webp' });
    });
});

/* Regression: the job replaced a texture pack's HD icons with vanilla ones on the PC, since it
 * never saw the port's mods/ folder. */
describe('Zelda icons with a texture pack', () => {
    it("draws the pack's HD texture where it has one, and the base archive's elsewhere", async () => {
        const asset = loaded.assets.get('2ship2harkinian');
        if (!asset) throw new Error('no asset code for 2ship2harkinian');
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-zelda-mods-'));
        fs.mkdirSync(path.join(dir, 'mods'));
        const bow = 'icon_item_static_yar/gItemIconBowTex';
        const bombs = 'icon_item_static_yar/gItemIconBombTex';
        fs.writeFileSync(path.join(dir, 'mm.o2r'), zipSync({ [bow]: otex32(), [bombs]: otex32() }));
        fs.writeFileSync(path.join(dir, 'mods/hd.o2r'), zipSync({ [`alt/${bow}`]: otex32(256) }));
        fs.writeFileSync(path.join(dir, 'mods/legacy.otr'), 'MPQ\x1a not a zip');
        const out = path.join(dir, 'out');
        const [quickJs, webp] = await Promise.all([loadQuickJs(), loadWebpEncoder()]);
        const failures: string[] = [];
        await runAssetJob(
            quickJs,
            {
                coreVersion: 'test',
                ...asset,
                gameId: '2ship2harkinian',
                inputs: ['mm.o2r', 'mods/hd.o2r', 'mods/legacy.otr'].map(f => path.join(dir, f)),
                inputRoot: dir,
                pick: 'folder',
                outDir: out,
            },
            {
                onEvent: e => {
                    if (e.kind === 'failed') failures.push(e.error);
                },
                isCancelled: () => false,
                log: () => undefined,
            },
            { webp },
        );
        expect(failures).toEqual([]);
        expect(fs.readdirSync(path.join(out, 'icons')).sort()).toEqual([
            'bombs.webp',
            'heros_bow.webp',
        ]);
    });
});

/* A square RGBA32 OTEX texture (version 0), opaque grey: 32 px like vanilla, or bigger (HD). */
function otex32(px = 32): Uint8Array {
    const raw = new Uint8Array(80 + px * px * 4).fill(128, 80);
    const v = new DataView(raw.buffer);
    raw.set([0x58, 0x45, 0x54, 0x4f], 4);
    v.setUint32(64, 1, true);
    v.setUint32(68, px, true);
    v.setUint32(72, px, true);
    v.setUint32(76, px * px * 4, true);
    return raw;
}
