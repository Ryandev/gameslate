import { useEffect, useMemo } from 'react';
import { spendPairingCode, takePairingCode } from '../pairing-link.js';

const spent = new Set<string>();

/** What the page says once Add a device's link paired it (PAIRING-11). */
export const pairedWords = (name: string) =>
    `This device is paired as ${name}: it can install plugins and build maps.`;

/**
 * On arrival, once: takes a `#pair=…` code out of the address bar and spends it, then says how it
 * went (PAIRING-11, 12).
 */
export function usePairingLink(flashToast: (msg: string) => void): void {
    const code = useMemo(() => takePairingCode(window.location, history), []);
    useEffect(() => {
        /* once per code: React's development mode runs an effect twice, and a second spend
         * would be refused and counted as a wrong code */
        if (code === null || spent.has(code)) return;
        spent.add(code);
        void spendPairingCode(code)
            .then(outcome =>
                flashToast(outcome.kind === 'paired' ? pairedWords(outcome.name) : outcome.reason),
            )
            .catch((e: unknown) =>
                flashToast(
                    `The PC's answer couldn't be read: ${e instanceof Error ? e.message : String(e)}`,
                ),
            );
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
    }, [code]);
}
