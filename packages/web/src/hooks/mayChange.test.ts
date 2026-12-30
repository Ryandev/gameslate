import { describe, expect, it } from 'vitest';
import type { PairingView } from '@mabelguide/sdk';
import { mayChangeOf } from './usePairing.js';

describe('mayChangeOf', () => {
    const rows: [PairingView | undefined, boolean | undefined][] = [
        [undefined, undefined],
        [{ asker: 'unpaired', hasMain: true }, false],
        [{ asker: 'paired', name: 'x', hasMain: true }, true],
        [{ asker: 'primary', name: 'x', devices: [], pending: [] }, true],
        [{ asker: 'pc', devices: [], pending: [], main: 'pc' }, true],
    ];
    it.each(rows)('PAIRING-16: %j may change: %s', (view, may) => {
        expect(mayChangeOf(view)).toBe(may);
    });
});
