import { beforeAll, describe, expect, it } from 'vitest';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { AssetSandbox, BytesInputSet } from './asset-sandbox.js';
import { loadQuickJs } from './index.js';

/* each asset emits binaries of 10 bytes; "caught" does it inside a try/catch */
const GUEST = `
const emit = n => { for (let i = 0; i < n; i++) __gsAssetsHost.emitBinary(new Uint8Array(10).buffer); };
globalThis.__gsAssets = {
    games: () => ['g'],
    listAssets: () => JSON.stringify({ assets: [], notes: [] }),
    buildAsset: (gameId, id) => {
        if (id === 'big') emit(5);
        if (id === 'caught') {
            try { emit(5); } catch (e) { /* the asset swallows it */ }
        }
        if (id === 'fits') emit(2);
        return JSON.stringify([]);
    },
};`;

describe('the output limit', () => {
    let quickJs: QuickJSWASMModule;
    beforeAll(async () => {
        quickJs = await loadQuickJs();
    });
    const make = () =>
        new AssetSandbox(quickJs, {
            name: 'demo',
            code: GUEST,
            inputs: new BytesInputSet([]),
            log: () => undefined,
            maxOutputBytes: 35,
        });

    it('OUTLIM-01: names the part, what it had written and the limit', () => {
        const sandbox = make();
        expect(() => sandbox.build('g', 'big')).toThrow(/big.*40 bytes.*limit of 35 bytes.*split/s);
        sandbox.dispose();
    });

    it('OUTLIM-01: an asset within the limit builds', () => {
        const sandbox = make();
        expect(sandbox.build('g', 'fits').binaries).toHaveLength(2);
        sandbox.dispose();
    });

    it('OUTLIM-02: switches the sandbox off even when the asset caught the refusal', () => {
        const sandbox = make();
        expect(() => sandbox.build('g', 'caught')).toThrow(/limit of 35 bytes/);
        expect(sandbox.switchedOff).toBe(true);
        sandbox.dispose();
    });
});
