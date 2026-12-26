import { useEffect, useState } from 'react';
import { z } from 'zod';
import type { NetworkAccessResponse } from '@gameslate/sdk';

/* only the OS is read: the rest of the answer is Settings' */
const PcOsOnly = z.object({ pcOs: z.enum(['windows', 'other']) });

/**
 * The PC's OS, as the PC says it (`/api/network`'s `pcOs`, which the daemon takes from its own OS
 * object): undefined until it answers, and for good if it never does. Words that differ by OS
 * (how a game is started: SHELL-25, 57) stay the Linux ones until it says `windows`, so an unknown
 * OS is never taken for Windows.
 */
export function usePcOs(): NetworkAccessResponse['pcOs'] | undefined {
    const [pcOs, setPcOs] = useState<NetworkAccessResponse['pcOs'] | undefined>(undefined);
    useEffect(() => {
        let stopped = false;
        fetch('/api/network', { cache: 'no-store' })
            .then(r => r.json())
            .then((json: unknown) => {
                const parsed = PcOsOnly.safeParse(json);
                if (!stopped && parsed.success) setPcOs(parsed.data.pcOs);
            })
            .catch(() => {
                /* Recovered: no answer leaves the OS unknown, and the words stay the Linux ones */
            });
        return () => {
            stopped = true;
        };
    }, []);
    return pcOs;
}

/** Whether a game is found running on this PC rather than launched through GameSlate: only when
 * the PC says it is Windows. */
export const startsByItself = (pcOs: NetworkAccessResponse['pcOs'] | undefined): boolean =>
    pcOs === 'windows';
