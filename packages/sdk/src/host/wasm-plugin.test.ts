import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildPlugin, MAX_WASM_BYTES, MAX_WASM_MODULES } from '../../build/build-plugin.mjs';
import { MAX_WASM_MODULES as SCHEMA_MAX_WASM_MODULES, SDK_API } from '../index.js';
import { MABEL_IMPORT_SDK } from '../plugin-package/manifest.js';
import { AssetSandbox, InputSet } from './asset-sandbox.js';
import { inspectPlugin, loadQuickJs, readPluginManifest, validatePlugin } from './index.js';
import { roomyClock } from './testing/roomy-clock.js';
import { importingModule, paletteModule } from './testing/wasm-modules.js';
import { WASM_MAX_MODULE_BYTES } from './wasm-host.js';

/*
 * A plugin bundling WebAssembly, end to end: `mabel-plugin build` copies and hashes its
 * module, the core's checks refuse a tampered or over-reaching one, and its asset code calls the
 * module through the real sandbox. The demonstration hot path (palette indices to RGBA, the loop
 * behind every indexed texture) runs both ways, so the work moved out of the interpreter is
 * measured, not assumed. It is counted in interpreter steps, not timed: a wall-clock ratio
 * (more than 3x) measured 2.39x in a loaded full check on 2026-12-12 (testing.md, "Time under
 * load").
 */

const ROOT = path.resolve(__dirname, '../../../..');
const alias = {
    '@mabelguide/sdk/plugin': path.join(ROOT, 'packages/sdk/src/plugin/index.ts'),
    '@mabelguide/sdk': path.join(ROOT, 'packages/sdk/src/index.ts'),
    zod: path.join(ROOT, 'node_modules/zod'),
};

const WIDTH = 1024;
const HEIGHT = 1024;
const PIXELS = WIDTH * HEIGHT;
/* palette at 0, indices after it, RGBA after them: 1 KB + 1 MB + 4 MB fits in 96 pages */
const MODULE_PAGES = 96;
/* the interpreter path takes 528 interrupt polls here, the module path none (its 7 clock reads
 * are the call's own budget bookkeeping); the count is deterministic, so the bound can be tight */
const INTERPRETER_WORK_RATIO = 50;

const ASSETS_TS = `
import { wasmModule, type InputFile, type PluginAssetsModule } from '@mabelguide/sdk/plugin';

const file = (inputs: readonly InputFile[], name: string): InputFile => {
    const found = inputs.find(f => f.name === name);
    if (!found) throw new Error('no ' + name);
    return found;
};

function expandInInterpreter(inputs: readonly InputFile[]): Uint8Array {
    const pixels = file(inputs, 'pixels.bin');
    const indices = pixels.read(0, pixels.size);
    const palette = new Uint32Array(file(inputs, 'palette.bin').read(0, 1024).buffer);
    const out = new Uint32Array(indices.length);
    for (let i = 0; i < indices.length; i++) out[i] = palette[indices[i] ?? 0] ?? 0;
    return new Uint8Array(out.buffer);
}

function expandInWasm(inputs: readonly InputFile[]): Uint8Array {
    const m = wasmModule('palette.wasm');
    const pixels = file(inputs, 'pixels.bin');
    if (pixels.handle === undefined) throw new Error('no input handle');
    const src = 1024;
    const dst = src + pixels.size;
    m.write(0, file(inputs, 'palette.bin').read(0, 1024));
    m.call('load', pixels.handle, 0, pixels.size, src);
    m.call('expand', src, pixels.size, 0, dst);
    return m.read(dst, pixels.size * 4);
}

const plugin: PluginAssetsModule = {
    id: 'wasm-demo',
    extractors: new Map([
        [
            'demo-game',
            () => ({
                listAssets: () => ({ assets: [], notes: [] }),
                buildAsset: (id: string, inputs: readonly InputFile[]) => [
                    {
                        kind: 'image' as const,
                        id,
                        width: ${WIDTH},
                        height: ${HEIGHT},
                        pixels: id === 'wasm' ? expandInWasm(inputs) : expandInInterpreter(inputs),
                    },
                ],
            }),
        ],
    ]),
};
export default plugin;
`;

const LIVE_TS = `export default { id: 'wasm-demo', packs: [], sources: [] };\n`;

let quickJs: QuickJSWASMModule;
let built: string;
let inputsDir: string;

beforeAll(async () => {
    quickJs = await loadQuickJs();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-wasm-plugin-'));
    const src = path.join(dir, 'plugin');
    fs.mkdirSync(path.join(src, 'wasm'), { recursive: true });
    fs.writeFileSync(
        path.join(src, 'manifest.json'),
        JSON.stringify({
            id: 'wasm-demo',
            name: 'Wasm demo',
            version: '0.1.0',
            sdkApi: SDK_API,
            code: { file: 'live.js', sha256: '0'.repeat(64) },
            games: [{ id: 'demo-game', title: 'Demo' }],
        }),
    );
    fs.writeFileSync(path.join(src, 'live.ts'), LIVE_TS);
    fs.writeFileSync(path.join(src, 'assets.ts'), ASSETS_TS);
    fs.writeFileSync(path.join(src, 'wasm/palette.wasm'), paletteModule({ min: MODULE_PAGES }));
    built = path.join(dir, 'dist/wasm-demo');
    await buildPlugin({ srcDir: src, outDir: built, testedWith: ['2.3.0'], alias });
    /* synthetic pixels and palette: no game data */
    inputsDir = path.join(dir, 'inputs');
    fs.mkdirSync(inputsDir);
    const pixels = new Uint8Array(PIXELS);
    for (let i = 0; i < PIXELS; i++) pixels[i] = (i * 31 + (i >> 10)) & 0xff;
    const palette = new Uint8Array(1024);
    for (let i = 0; i < 1024; i++) palette[i] = (i * 7) & 0xff;
    fs.writeFileSync(path.join(inputsDir, 'pixels.bin'), pixels);
    fs.writeFileSync(path.join(inputsDir, 'palette.bin'), palette);
}, 60_000);

/** A copy of the built plugin with `change` applied, and the core's verdict on it. It loads in
 * the sandbox with room: its load budget, 3 s then, ran out in a loaded full check (2026-12-16,
 * "loading: interrupted"). */
function inspectChanged(change: (dir: string) => void): string | null {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-wasm-changed-'));
    fs.cpSync(built, dir, { recursive: true });
    change(dir);
    const read = readPluginManifest(dir);
    if ('problem' in read) return read.problem;
    const inspected = inspectPlugin(quickJs, dir, read.manifest, {
        coreVersion: '2.3.0',
        log: () => {},
        now: roomyClock,
    });
    if (typeof inspected === 'string') return inspected;
    inspected.dispose();
    return null;
}

/* each test inspects a copy of the built plugin in QuickJS, compiling its module: seconds under a
 * loaded full check, past vitest's 5 s. Room, not a budget (testing.md, "Time under load"). */
describe('a plugin with WebAssembly', { timeout: 30_000 }, () => {
    it("is built under the loader's limits", () => {
        expect([MAX_WASM_MODULES, MAX_WASM_BYTES]).toEqual([
            SCHEMA_MAX_WASM_MODULES,
            WASM_MAX_MODULE_BYTES,
        ]);
    });

    it("keeps its sandboxes' budgets on the clock the inspection is given", () => {
        const read = readPluginManifest(built);
        if ('problem' in read) throw new Error(read.problem);
        let clockReads = 0;
        const inspected = inspectPlugin(quickJs, built, read.manifest, {
            coreVersion: '2.3.0',
            log: () => {},
            now: () => ++clockReads,
        });
        if (typeof inspected === 'string') throw new Error(inspected);
        inspected.dispose();
        expect(clockReads).toBeGreaterThan(0);
    });

    it('is built with its module copied and pinned in the manifest', () => {
        const manifest: unknown = JSON.parse(
            fs.readFileSync(path.join(built, 'manifest.json'), 'utf8'),
        );
        const bytes = fs.readFileSync(path.join(built, 'palette.wasm'));
        expect(manifest).toMatchObject({
            wasm: [
                { file: 'palette.wasm', sha256: createHash('sha256').update(bytes).digest('hex') },
            ],
        });
        expect(inspectChanged(() => {})).toBeNull();
    });

    it('is refused when a module differs from its hash', () => {
        const problem = inspectChanged(dir => {
            const file = path.join(dir, 'palette.wasm');
            const bytes = fs.readFileSync(file);
            const at = bytes.length - 2;
            bytes.writeUInt8(bytes.readUInt8(at) ^ 1, at);
            fs.writeFileSync(file, bytes);
        });
        expect(problem).toBe("palette.wasm doesn't match its hash");
    });

    it('is refused when a module imports outside the allow-list, even with a matching hash', () => {
        const problem = inspectChanged(dir => {
            const bytes = importingModule('wasi_snapshot_preview1', 'fd_write');
            fs.writeFileSync(path.join(dir, 'palette.wasm'), bytes);
            const manifestFile = path.join(dir, 'manifest.json');
            const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
            manifest.wasm[0].sha256 = createHash('sha256').update(bytes).digest('hex');
            fs.writeFileSync(manifestFile, JSON.stringify(manifest));
        });
        expect(problem).toMatch(/^palette\.wasm: it imports wasi_snapshot_preview1\.fd_write/);
    });

    it('is refused when live-only code bundles a module importing an asset capability', () => {
        const problem = inspectChanged(dir => {
            const manifestFile = path.join(dir, 'manifest.json');
            const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
            delete manifest.assets;
            fs.writeFileSync(manifestFile, JSON.stringify(manifest));
        });
        expect(problem).toMatch(/^palette\.wasm: it imports gameslate\.input_read/);
    });

    it('PLUGINLOAD-36: validate says it of live code that names a module, and not of asset code that does', async () => {
        const validated = (dir: string) => validatePlugin(dir, { log: () => {}, now: roomyClock });
        expect((await validated(built)).problems).toEqual([]);
        const withLive = (text: string) => {
            let changed = '';
            inspectChanged(dir => {
                changed = dir;
                const live = path.join(dir, 'live.js');
                fs.appendFileSync(live, text);
                const manifestFile = path.join(dir, 'manifest.json');
                const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
                manifest.code.sha256 = createHash('sha256')
                    .update(fs.readFileSync(live))
                    .digest('hex');
                fs.writeFileSync(manifestFile, JSON.stringify(manifest));
            });
            return changed;
        };
        const named = withLive(
            "globalThis.words = 'palette.wasm is not read; my-palette.wasm is';",
        );
        expect((await validated(named)).problems).toEqual([]);
        const calls = withLive("globalThis.later = () => __gsWasm.call('palette.wasm', 'run');");
        expect((await validated(calls)).problems).toEqual([
            'wasm: live.js names palette.wasm, and live code runs no WebAssembly module: call it in the asset code and keep what it makes as an asset, or do this work in the live code itself',
        ]);
    });

    it('BRAND-09: validate asks a module importing from the new name for its minSdk, and the app loads it', async () => {
        const validated = (dir: string) => validatePlugin(dir, { log: () => {}, now: roomyClock });
        expect((await validated(built)).problems).toEqual([]);
        let changed = '';
        const refused = inspectChanged(dir => {
            changed = dir;
            const bytes = paletteModule({ min: MODULE_PAGES }, ['mabel']);
            fs.writeFileSync(path.join(dir, 'palette.wasm'), bytes);
            const manifestFile = path.join(dir, 'manifest.json');
            const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
            manifest.wasm[0].sha256 = createHash('sha256').update(bytes).digest('hex');
            manifest.minSdk = '0.49.0';
            fs.writeFileSync(manifestFile, JSON.stringify(manifest));
        });
        expect(refused).toBeNull();
        expect((await validated(changed)).problems).toEqual([
            `wasm: palette.wasm imports from \`mabel\`, which an older app refuses: set "minSdk": "${MABEL_IMPORT_SDK}" or later in manifest.json (it says 0.49.0)`,
        ]);
    });

    it.each([
        [
            'a module that is not WebAssembly',
            'x.wasm',
            /wasm\/x\.wasm is not a valid WebAssembly module/,
        ],
        [
            'anything but a built module',
            'notes.txt',
            /wasm\/notes\.txt: the folder holds only built modules/,
        ],
        [
            'a manifest listing wasm with no folder',
            null,
            /lists wasm, but there is no wasm\/ folder/,
        ],
    ])('is refused at build time: %s', async (_, file, problem) => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-wasm-bad-'));
        /* the built manifest, which lists wasm */
        fs.writeFileSync(
            path.join(dir, 'manifest.json'),
            fs.readFileSync(path.join(built, 'manifest.json')),
        );
        fs.writeFileSync(path.join(dir, 'live.ts'), LIVE_TS);
        if (file) {
            fs.mkdirSync(path.join(dir, 'wasm'));
            fs.writeFileSync(path.join(dir, 'wasm', file), 'not wasm');
        }
        await expect(
            buildPlugin({ srcDir: dir, outDir: path.join(dir, 'out'), testedWith: [], alias }),
        ).rejects.toThrow(problem);
    });

    it('builds the same pixels through its module, with the hot loop out of the interpreter', () => {
        const read = readPluginManifest(built);
        if ('problem' in read) throw new Error(read.problem);
        const inspected = inspectPlugin(quickJs, built, read.manifest, {
            coreVersion: '2.3.0',
            log: () => {},
            now: roomyClock,
        });
        if (typeof inspected === 'string') throw new Error(inspected);
        if (!inspected.assets) throw new Error('the asset code was not loaded');
        const inputs = new InputSet(
            [path.join(inputsDir, 'pixels.bin'), path.join(inputsDir, 'palette.bin')],
            inputsDir,
        );
        /* QuickJS polls its interrupt handler, which reads the budget clock, every so many
         * bytecode steps: clock reads count interpreter work, the same on any machine and load */
        let clockReads = 0;
        const sandbox = new AssetSandbox(quickJs, {
            name: 'wasm-demo',
            code: inspected.assets.code,
            wasm: inspected.assets.wasm,
            inputs,
            log: () => {},
            now: () => ++clockReads,
        });
        const counted = (id: string) => {
            const before = clockReads;
            const out = sandbox.build('demo-game', id);
            return { steps: clockReads - before, pixels: out.binaries[0] };
        };
        try {
            counted('wasm'); /* instantiates the module */
            const js = counted('js');
            const wasm = counted('wasm');
            /* Buffer.equals: toEqual walks 4 MB element by element for seconds */
            expect(js.pixels && wasm.pixels && Buffer.from(js.pixels).equals(wasm.pixels)).toBe(
                true,
            );
            expect(wasm.pixels?.length).toBe(PIXELS * 4);
            expect(js.steps / wasm.steps).toBeGreaterThan(INTERPRETER_WORK_RATIO);
        } finally {
            sandbox.dispose();
            inputs.close();
            inspected.dispose();
        }
    }, 60_000);
});
