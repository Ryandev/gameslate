import { loadQuickJs } from '@gameslate/sdk/host';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { beforeAll, describe, expect, it } from 'vitest';
import { EngineMemory } from './engineMemory.js';
import { NotYetError, startLiveRun } from './liveRunner.js';

/*
 * The plugin's live code as the page runs it (DEMO-23): the real QuickJS and the SDK's sandbox,
 * a small guest written here, and an engine memory over a heap seeded by the test.
 */

const BUILD = 'c'.repeat(64);
const info = { wasmSha256: BUILD, jsSha256: 'd'.repeat(64), sourceOffer: 'engine/source/' };

let quickJs: QuickJSWASMModule;
beforeAll(async () => {
    quickJs = await loadQuickJs();
});

const pack = {
    id: 'doom',
    title: 'Doom',
    world: { unitsPerMeter: 1 },
    catalogue: {
        items: [],
        counters: [],
        flagSets: [],
        inventoryLayouts: [],
        missions: [],
        collectibles: [],
        reference: [],
        chips: [],
        pinRules: [],
    },
};

/* a guest that reads the heap's byte at 4 as the location, and answers its views as `views` says */
function guest(opts: { build?: string; session?: boolean; poll?: string; views?: string } = {}) {
    const description = {
        id: 'idtech1',
        packs: [pack],
        sources: [
            {
                gameId: 'doom',
                stateSchemaVersion: 1,
                capabilities: ['location'],
                supportedBuildIds: [[opts.build ?? BUILD, { region: 'any' }]],
                executableHints: ['doom'],
            },
        ],
    };
    const state = `JSON.stringify({ phase: 'in_stage', provenance: { source: 'ram', asOf: 0 },
        locationId: 'map' + new Uint8Array(__gsHost.read(h, '4', 1))[0], position: null,
        inventory: [], objectives: {}, flags: {} })`;
    return `
        globalThis.__gs = {
            describe: () => ${JSON.stringify(JSON.stringify(description))},
            createSession: () => ${opts.session === false ? 'false' : 'true'},
            poll: h => { ${opts.poll ?? `return ${state};`} },
            closeSession: () => undefined,
            views: () => ${opts.views ?? `JSON.stringify({ facts: ['ok'], statusStrip: null, timelines: [] })`},
        };
    `;
}

const heap = () => {
    const ram = new Uint8Array(64);
    ram[4] = 7;
    return new EngineMemory(() => ram, info, { P_MobjThinker: 3 });
};
const start = (code: string, memory = heap()) =>
    startLiveRun({ quickJs, code, memory, log: () => undefined });

describe('the plugin reading the engine', () => {
    it("DEMO-23: a plugin that reads this build polls a state read from the engine's memory, and its views", () => {
        const run = start(guest());
        const reading = run.poll();
        expect(reading?.state.locationId).toBe('map7');
        expect(reading?.views?.facts).toEqual(['ok']);
        expect(run.takeProblem()).toBeNull();
        run.dispose();
    });

    it('DEMO-23: a plugin for another build of the engine is refused, with the reason', () => {
        expect(() => start(guest({ build: 'e'.repeat(64) }))).toThrow(
            /does not read this engine build/,
        );
    });

    it('DEMO-23: a plugin that cannot start yet (the engine has not set up what it reads) is the retryable kind of failure', () => {
        expect(() => start(guest({ session: false }))).toThrow(NotYetError);
    });

    it('DEMO-23: a poll that fails is reported as a problem, not left as a quiet "no reading"', () => {
        const run = start(guest({ poll: `throw new Error('boom');` }));
        expect(run.poll()).toBeNull();
        expect(run.takeProblem()).toMatch(/^threw/);
        expect(run.takeProblem()).toBeNull();
        run.dispose();
    });

    it('DEMO-23: a plugin switched off for breaking a limit is reported, and stays off', () => {
        const run = start(guest({ poll: `for (;;) {}` }));
        expect(run.poll()).toBeNull();
        expect(run.takeProblem()).not.toBeNull();
        run.dispose();
    });

    it('DEMO-23: views that cannot be read keep the state and are reported, not thrown', () => {
        const run = start(guest({ views: `'not json'` }));
        const reading = run.poll();
        expect(reading?.state.locationId).toBe('map7');
        expect(reading?.views).toBeNull();
        expect(run.takeProblem()).toMatch(/^views:/);
        run.dispose();
    });
});
