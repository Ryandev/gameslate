import { vi } from 'vitest';
import type { PairingView } from '@mabelguide/sdk';
import type { PairingApi } from '../hooks/usePairing.js';

/** Pairing as Settings sees it, seen as `view` (the PC's own page with nothing paired unless
 * told), with every action a spy. */
export function pairingApi(over: Partial<PairingApi> = {}): PairingApi {
    const view: PairingView = { asker: 'pc', devices: [], pending: [], main: 'pc' };
    return {
        view,
        error: null,
        code: null,
        ranOut: false,
        adding: false,
        add: vi.fn(),
        renew: vi.fn(),
        closeCode: vi.fn(),
        cancel: vi.fn(),
        remove: vi.fn(),
        makeMain: vi.fn(() => Promise.resolve({ kind: 'made' as const, before: null })),
        rename: vi.fn(() => Promise.resolve(null)),
        reset: vi.fn(() => Promise.resolve(null)),
        recheck: vi.fn(),
        ...over,
    };
}
