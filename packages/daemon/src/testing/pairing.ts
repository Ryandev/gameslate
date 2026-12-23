import { Pairing } from '../pairing/pairing.js';
import { PairingStore } from '../pairing/store.js';

/** Pairing with no device paired, its file in `configDir`, and no links (the network off). The
 * clocks stand still: a test of pairing's times makes its own store (pairing-store.test.ts). */
export function noPairing(configDir: string): Pairing {
    return new Pairing({
        store: new PairingStore({ configDir, now: () => 0, monotonic: () => 0 }),
        links: () => null,
        port: () => 4310,
    });
}
