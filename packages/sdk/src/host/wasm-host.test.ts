import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { beforeAll, describe, expect, it } from 'vitest';
import { ASSET_LIMITS, assetWasmFunctions, InputSet } from './asset-sandbox.js';
import { loadQuickJs, QuickJsGuest, type GuestLimits } from './quickjs-guest.js';
import {
    addModule,
    funcrefModule,
    growModule,
    i64Module,
    importingModule,
    ownMemoryModule,
    paletteModule,
    sharedMemoryModule,
    spinModule,
    twoMemoriesModule,
} from './testing/wasm-modules.js';
import {
    WASM_MAX_MODULE_BYTES,
    WASM_PAGE_BYTES,
    WasmInstances,
    wasmModuleProblem,
    type WasmFile,
} from './wasm-host.js';

/*
 * A plugin's WebAssembly behind the sandbox's bridge: what a module may import, its memory cap,
 * the time budget, and what a guest can reach through it. Guests here are hand-written scripts
 * calling `__gsWasm` with asset code's capabilities (wasm-plugin.test.ts runs a built plugin).
 */

let quickJs: QuickJSWASMModule;
beforeAll(async () => {
    quickJs = await loadQuickJs();
});

/* A guest's budget: the time-budget tests spend it, so it's short there. Elsewhere a guest
 * gets room for a loaded machine, as its first WebAssembly call also compiles the module:
 * 300 ms ran out under a loaded full check (backlog item 60). */
const BUDGET_UNDER_TEST_MS = 300;
/* a budget under test, on a clock that stays put: the guest's start-up spends none of it, so the
 * module's watchdog gets all of it (its own stop runs on real time) */
const UNDER_TEST = { callMs: BUDGET_UNDER_TEST_MS, now: () => 0 };
const LIMITS: GuestLimits = {
    memoryBytes: 64 << 20,
    stackBytes: 1 << 20,
    loadMs: 10_000,
    loadWallMs: 10_000,
    callMs: 10_000,
    callWallMs: 10_000,
};
const ASSET_ALLOWED = new Set(['input_read']);
const MAY_IMPORT = 'a module may import only env.memory, gameslate.input_read, mabel.input_read';

/** A guest whose `run()` evaluates `body`, with `modules` bundled and `inputs` open. */
function guest(
    body: string,
    modules: WasmFile[],
    opts: {
        inputs?: InputSet;
        maxMemoryBytes?: number;
        callMs?: number;
        now?: () => number;
        /** a hook the guest calls first */
        before?: () => void;
    } = {},
) {
    const lines: string[] = [];
    const inputs = opts.inputs ?? new InputSet([]);
    const g = new QuickJsGuest(quickJs, {
        name: 'demo',
        code: `globalThis.__gsTest = { run: () => { __gsTestHost.before(); ${body} } };`,
        file: 'assets.js',
        limits: { ...LIMITS, callMs: opts.callMs ?? LIMITS.callMs },
        apiGlobal: '__gsTest',
        host: { __gsTestHost: { before: () => opts.before?.() } },
        wasm: {
            modules,
            functions: assetWasmFunctions(inputs),
            maxMemoryBytes: opts.maxMemoryBytes ?? ASSET_LIMITS.wasmMemoryBytes,
            maxReadBytes: 1024,
        },
        log: l => lines.push(l),
        ...(opts.now ? { now: opts.now } : {}),
    });
    return { g, lines, run: () => g.call('run', []) };
}

const mod = (file: string, bytes: Uint8Array<ArrayBuffer>): WasmFile => ({ file, bytes });

describe('the import allow-list', () => {
    it('accepts env.memory and the capabilities the sandbox offers', () => {
        expect(wasmModuleProblem(paletteModule({ min: 1 }), ASSET_ALLOWED, 1 << 30)).toBeNull();
        expect(wasmModuleProblem(addModule(), new Set(), 1 << 30)).toBeNull();
    });

    /* released plugins (the Zeldas') ask by the old name, whatever the app is called now:
     * tools/rename-to-mabel.mjs leaves it, and it goes once they are built again */
    it.each(['gameslate', 'mabel'])(
        'BRAND-09: a module that imports its reads from %s reads an input',
        host => {
            const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-wasm-name-'));
            const file = path.join(dir, 'in.bin');
            fs.writeFileSync(file, Uint8Array.of(10, 20, 30, 40));
            const inputs = new InputSet([file]);
            const { run } = guest(
                `__gsWasm.call('p.wasm', 'load', 1, 1, 3, 8);
                 return Array.from(new Uint8Array(__gsWasm.read('p.wasm', 8, 3)));`,
                [mod('p.wasm', paletteModule({ min: 1 }, [host]))],
                { inputs },
            );
            expect(run()).toEqual([20, 30, 40]);
            inputs.close();
        },
    );

    it.each(['Mabel', 'mabelguide', 'mabel ', 'mabel.', '', '__proto__', 'constructor', '0'])(
        'BRAND-09: refuses the same read from any other name: "%s"',
        host => {
            const bytes = paletteModule({ min: 1 }, [host]);
            expect(wasmModuleProblem(bytes, ASSET_ALLOWED, 1 << 30)).toBe(
                `it imports ${host}.input_read (function); ${MAY_IMPORT}`,
            );
            const { run } = guest(`return __gsWasm.memoryBytes('p.wasm');`, [mod('p.wasm', bytes)]);
            expect(run).toThrow(/p\.wasm: it imports /);
        },
    );

    it('BRAND-09: refuses a module that imports from both names', () => {
        const bytes = paletteModule({ min: 1 }, ['mabel', 'gameslate']);
        expect(wasmModuleProblem(bytes, ASSET_ALLOWED, 1 << 30)).toMatch(/imports from two names/);
    });

    it('BRAND-09: the new name offers no more than the old one', () => {
        for (const bytes of [
            importingModule('mabel', 'spawn'),
            importingModule('mabel', 'input_read', 'global'),
        ])
            expect(wasmModuleProblem(bytes, ASSET_ALLOWED, 1 << 30)).toMatch(/may import only/);
        /* live code's modules import nothing, by either name */
        expect(wasmModuleProblem(paletteModule({ min: 1 }, ['mabel']), new Set(), 1 << 30)).toMatch(
            /imports mabel\.input_read/,
        );
    });

    it.each([
        ['a WASI call', importingModule('wasi_snapshot_preview1', 'fd_write')],
        ['an env function', importingModule('env', 'eval')],
        ['a capability under another module', importingModule('env', 'input_read')],
        ['an unknown capability', importingModule('gameslate', 'spawn')],
        ['a global', importingModule('env', 'g', 'global')],
    ])('refuses %s', (_, bytes) => {
        const problem = wasmModuleProblem(bytes, ASSET_ALLOWED, 1 << 30);
        expect(problem).toMatch(/^it imports /);
        expect(problem).toContain(`; ${MAY_IMPORT}`);
    });

    it("refuses a capability the sandbox doesn't offer (live code's modules import none)", () => {
        expect(wasmModuleProblem(paletteModule({ min: 1 }), new Set(), 1 << 30)).toMatch(
            /imports gameslate\.input_read/,
        );
    });

    it('refuses a module at instantiation when its imports are outside the allow-list', () => {
        const { run } = guest(`return __gsWasm.call('bad.wasm', 'f');`, [
            mod('bad.wasm', importingModule('env', 'eval')),
        ]);
        expect(run).toThrow(/bad\.wasm: it imports env\.eval/);
    });

    it('refuses a module importing env.memory twice, and one over the size limit', () => {
        expect(wasmModuleProblem(twoMemoriesModule(), ASSET_ALLOWED, 1 << 30)).toMatch(
            /imports env\.memory twice/,
        );
        expect(
            wasmModuleProblem(new Uint8Array(WASM_MAX_MODULE_BYTES + 1), ASSET_ALLOWED, 1 << 30),
        ).toMatch(/over \d+ bytes/);
    });

    it('refuses what is not WebAssembly, and memories the core cannot cap', () => {
        expect(wasmModuleProblem(new Uint8Array([1, 2, 3]), ASSET_ALLOWED, 1 << 30)).toMatch(
            /not a valid WebAssembly module/,
        );
        expect(wasmModuleProblem(ownMemoryModule(), ASSET_ALLOWED, 1 << 30)).toMatch(
            /defines its own memory/,
        );
        expect(wasmModuleProblem(sharedMemoryModule(), ASSET_ALLOWED, 1 << 30)).toMatch(
            /shared or 64-bit/,
        );
        expect(
            wasmModuleProblem(growModule({ min: 17 }), ASSET_ALLOWED, 16 * WASM_PAGE_BYTES),
        ).toMatch(/starts with more memory/);
    });
});

describe('the memory cap', () => {
    it('fails a memory.grow past the sandbox maximum, and allows one within it', () => {
        const { run } = guest(
            `return [__gsWasm.call('grow.wasm', 'grow', 3), __gsWasm.call('grow.wasm', 'grow', 1),
                     __gsWasm.call('grow.wasm', 'pages')];`,
            [mod('grow.wasm', growModule({ min: 1 }))],
            { maxMemoryBytes: 4 * WASM_PAGE_BYTES },
        );
        /* 1 → 4 pages succeeds (returns the old size); a fifth page fails with -1 */
        expect(run()).toEqual([1, -1, 4]);
    });

    /* binaryen (AssemblyScript) writes function imports before the memory: its limits are read
     * past them */
    it('reads the memory limits after a function import', () => {
        const files = [mod('grow.wasm', growModule({ min: 2, max: 3 }, true))];
        expect(wasmModuleProblem(files[0]!.bytes, ASSET_ALLOWED, 1 << 30)).toBeNull();
        const { run } = guest(
            `return [__gsWasm.memoryBytes('grow.wasm'), __gsWasm.call('grow.wasm', 'grow', 2),
                     __gsWasm.call('grow.wasm', 'grow', 1)];`,
            files,
        );
        expect(run()).toEqual([2 * WASM_PAGE_BYTES, -1, 2]);
    });

    it("keeps a module's own smaller maximum", () => {
        const { run } = guest(`return __gsWasm.call('grow.wasm', 'grow', 2);`, [
            mod('grow.wasm', growModule({ min: 1, max: 2 })),
        ]);
        expect(run()).toBe(-1);
    });
});

describe('the time budget', () => {
    /* asset code's path: no clock given, so the budget is kept by the monotonic clock. No time bound: load
     * can stretch the stop, not prevent it. The loop grows an array slowly, so a guest the clock
     * fails to stop ends at the memory cap seconds later and fails here, not hanging the run
     * (vitest can't time out a synchronous test). */
    it('stops a guest loop by the real clock when none is given', () => {
        const { g, run } = guest(
            'const a = []; for (;;) { for (let i = 0; i < 20; i++) {} a.push(0); }',
            [],
            { callMs: BUDGET_UNDER_TEST_MS },
        );
        expect(run).toThrow(/interrupted/);
        expect(g.switchedOff).toBe(true);
    });

    it('stops a module that never returns and switches the guest off', () => {
        const { g, run, lines } = guest(
            `return __gsWasm.call('spin.wasm', 'spin');`,
            [mod('spin.wasm', spinModule())],
            UNDER_TEST,
        );
        /* the module's watchdog gets what's left of the guest's budget: the message names it (a
         * wall-clock bound on the stop is machine load's to break) */
        expect(run).toThrow(/spin\.wasm spin ran past its \d+ ms budget and was stopped/);
        const budgetMs = Number(/ran past its (\d+) ms budget/.exec(lines.join('\n'))?.[1]);
        expect(budgetMs).toBe(BUDGET_UNDER_TEST_MS);
        expect(g.switchedOff).toBe(true);
        expect(lines.join('\n')).toMatch(/broke a sandbox limit/);
        expect(run).toThrow(/switched off/);
    });

    it('switches the guest off even when its code catches the stop', () => {
        const { g, run } = guest(
            `try { __gsWasm.call('spin.wasm', 'spin'); } catch (e) { return 'caught'; }`,
            [mod('spin.wasm', spinModule())],
            UNDER_TEST,
        );
        expect(run()).toBe('caught');
        expect(g.switchedOff).toBe(true);
    });

    it('REPORTS-55: a limit broken before the overrun stays the one that switched the guest off', () => {
        const { g, run, lines } = guest(
            `try { __gsWasm.call('spin.wasm', 'spin'); } catch (e) { return 'caught'; }`,
            [mod('spin.wasm', spinModule())],
            { ...UNDER_TEST, before: () => void g.breakLimit('read too much') },
        );
        run();
        expect(g.switchedOffFor?.kind).toBe('over-read-budget');
        expect(g.takeLateFault()?.kind).toBe('over-read-budget');
        expect(lines.filter(l => /broke a sandbox limit/.test(l))).toHaveLength(1);
    });

    it('stops a start function that never returns', () => {
        const { run } = guest(
            `return __gsWasm.memoryBytes('spin.wasm');`,
            [mod('spin.wasm', spinModule(true))],
            UNDER_TEST,
        );
        expect(run).toThrow(/ran past its \d+ ms budget/);
    });
});

describe('what a guest can reach', () => {
    it('reaches only exported functions, by own name', () => {
        const files = [mod('add.wasm', addModule())];
        expect(guest(`return __gsWasm.call('add.wasm', 'add', 2, 3);`, files).run()).toBe(5);
        for (const name of ['constructor', '__proto__', 'toString', 'missing'])
            expect(guest(`return __gsWasm.call('add.wasm', '${name}');`, files).run).toThrow(
                /exports no function/,
            );
        expect(guest(`return __gsWasm.call('other.wasm', 'add');`, files).run).toThrow(
            /bundles no WebAssembly module other\.wasm/,
        );
    });

    it('passes only numbers in and out: no host object crosses', () => {
        const files = [mod('add.wasm', addModule()), mod('ref.wasm', funcrefModule())];
        expect(guest(`return __gsWasm.call('ref.wasm', 'f');`, files).run).toThrow(
            /returned something other than a number/,
        );
        expect(guest(`return __gsWasm.call('add.wasm', 'add', {}, 1);`, files).run).toThrow(
            /only numbers/,
        );
        expect(
            guest(`return __gsWasm.call({ toString() { return 'add.wasm'; } }, 'add');`, files).run,
        ).toThrow(/named by a string/);
        expect(
            guest(`return [typeof WebAssembly, Object.keys(__gsWasm).sort().join()];`, files).run(),
        ).toEqual(['undefined', 'call,memoryBytes,read,write']);
    });

    it('gives an i64 result as a number when a number holds it exactly', () => {
        const files = [mod('i64.wasm', i64Module())];
        expect(guest(`return __gsWasm.call('i64.wasm', 'small');`, files).run()).toBe(42);
        expect(guest(`return __gsWasm.call('i64.wasm', 'huge');`, files).run).toThrow(
            /other than a number/,
        );
    });

    it('refuses a call when the budget has no time left', () => {
        const wasm = new WasmInstances(
            {
                modules: [mod('add.wasm', addModule())],
                functions: () => ({}),
                maxMemoryBytes: 0,
                maxReadBytes: 0,
            },
            () => {},
        );
        /* the first call also compiles and instantiates the module: a tight budget flaked under load */
        expect(wasm.call('add.wasm', 'add', [1, 2], 2_000)).toBe(3);
        expect(() => wasm.call('add.wasm', 'add', [1, 2], 0)).toThrow(/no time left/);
    });

    it('copies byte ranges in and out, and refuses one past the end of memory', () => {
        const files = [mod('grow.wasm', growModule({ min: 1 }))];
        const { run } = guest(
            `__gsWasm.write('grow.wasm', 100, new Uint8Array([7, 8, 9]).buffer);
             return Array.from(new Uint8Array(__gsWasm.read('grow.wasm', 99, 5)));`,
            files,
        );
        expect(run()).toEqual([0, 7, 8, 9, 0]);
        expect(guest(`__gsWasm.read('grow.wasm', ${WASM_PAGE_BYTES - 2}, 3);`, files).run).toThrow(
            /past the end of grow\.wasm's memory/,
        );
        expect(guest(`__gsWasm.read('grow.wasm', 0, 1025);`, files).run).toThrow(
            /read of 1025 bytes is over the limit/,
        );
        for (const [ptr, length] of [
            [-1, 1],
            [1.5, 1],
            [0, -1],
        ])
            expect(guest(`__gsWasm.read('grow.wasm', ${ptr}, ${length});`, files).run).toThrow(
                /whole-number pointer/,
            );
        expect(guest(`__gsWasm.write('grow.wasm', 0, new Uint8Array([1]));`, files).run).toThrow(
            /write takes an ArrayBuffer/,
        );
    });

    it("reads an input straight into the module's memory, within its bounds", () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-wasm-'));
        const file = path.join(dir, 'in.bin');
        fs.writeFileSync(file, Uint8Array.of(10, 20, 30, 40));
        const inputs = new InputSet([file]);
        const files = [mod('p.wasm', paletteModule({ min: 1 }))];
        const read = guest(
            `__gsWasm.call('p.wasm', 'load', 1, 1, 3, 8);
             return Array.from(new Uint8Array(__gsWasm.read('p.wasm', 8, 3)));`,
            files,
            { inputs },
        );
        expect(read.run()).toEqual([20, 30, 40]);
        const past = guest(`__gsWasm.call('p.wasm', 'load', 1, 2, 3, 0);`, files, { inputs });
        expect(past.run).toThrow(/a read past the end of in\.bin/);
        const outside = guest(
            `__gsWasm.call('p.wasm', 'load', 1, 0, 4, ${WASM_PAGE_BYTES - 2});`,
            files,
            {
                inputs,
            },
        );
        expect(outside.run).toThrow(/input_read past the end of the module's memory/);
        inputs.close();
    });
});
