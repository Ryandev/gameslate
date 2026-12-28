import { useEffect, useState } from 'react';
import { z } from 'zod';

/* only these are read: the rest of the answer is Settings' */
const PcRead = z.object({
    pcOs: z.enum(['windows', 'other']),
    windowsGames: z.boolean().optional(),
});
export type PcRead = z.infer<typeof PcRead>;

/**
 * What the PC says of itself (`/api/network`: its system, and whether the core lists any Windows
 * game): undefined until it answers, and again asked each time the connection goes live, so a
 * page that opened before the PC came up is not left unknowing. Words that differ by system (how a
 * game is started: SHELL-25, 57, 59) stay the Linux ones until it says otherwise: an unknown PC is
 * never taken for Windows.
 */
export function usePcOs(live: boolean): PcRead | undefined {
    const [read, setRead] = useState<PcRead | undefined>(undefined);
    useEffect(() => {
        if (!live) return;
        let stopped = false;
        fetch('/api/network', { cache: 'no-store' })
            .then(r => r.json())
            .then((json: unknown) => {
                const parsed = PcRead.safeParse(json);
                if (!stopped && parsed.success) setRead(parsed.data);
            })
            .catch(() => {
                /* Recovered: no answer leaves the PC unknown, and the words stay the Linux ones */
            });
        return () => {
            stopped = true;
        };
    }, [live]);
    return read;
}

/** Whether a game is found running here rather than launched through GameSlate, and the core
 * lists a Windows game that can be: only then is "start a game GameSlate supports" true (SHELL-58). */
export const startsByItself = (read: PcRead | undefined): boolean =>
    read?.pcOs === 'windows' && read.windowsGames === true;
