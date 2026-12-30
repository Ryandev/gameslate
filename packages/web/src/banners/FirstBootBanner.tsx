import { useEffect, useState } from 'react';
import { z } from 'zod';

/** What the PC's page says after a Factory reset started on the PC (PAIRING-65), under the bar:
 * the page that claimed, and the page that another device beat to it. */
export const FIRST_BOOT_CLAIMED = 'GameSlate was reset. This device is now the primary device.';
export const FIRST_BOOT_OTHER = 'GameSlate was reset. Another device is now the primary device.';

/* only these fields are read: the first-boot answer is its own route, on no pairing view, so no
 * device is told it (PAIRING-65) */
const FirstBootSchema = z.object({ reset: z.boolean() });
const MainSchema = z.object({ main: z.enum(['none', 'pc', 'device']) });

/* until the page has claimed (PAIRING-59) it asks who the primary device is this often */
const CLAIM_POLL_MS = 2000;

async function read<T>(
    url: string,
    schema: z.ZodType<T>,
    init: RequestInit = {},
): Promise<T | null> {
    const res = await fetch(url, { cache: 'no-store', ...init });
    return res.ok ? schema.parse(await res.json()) : null;
}

/** The notice for this opening of the PC's page, or null. The daemon answers only the PC's own
 * page, and once: a page that isn't the PC's (a refusal) and a PC with no reset to tell of show
 * nothing. */
export function useFirstBoot(): string | null {
    const [notice, setNotice] = useState<string | null>(null);
    useEffect(() => {
        let stopped = false;
        let timer: number | undefined;
        const whoIsMain = async (): Promise<void> => {
            const view = await read('/api/pairing', MainSchema);
            if (stopped) return;
            if (view === null || view.main === 'none') {
                timer = window.setTimeout(() => void whoIsMain().catch(noNotice), CLAIM_POLL_MS);
                return;
            }
            setNotice(view.main === 'pc' ? FIRST_BOOT_CLAIMED : FIRST_BOOT_OTHER);
        };
        /* Recovered: a notice is a courtesy and the PC's own answer is the truth; a failed read
         * (the PC away, an answer this page doesn't read) shows none and changes nothing */
        const noNotice = () => undefined;
        void read('/api/first-boot', FirstBootSchema, {
            /* a POST: answering clears the flag, which no stray GET may do */
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{}',
        })
            .then(answer => (answer?.reset === true ? whoIsMain() : undefined))
            .catch(noNotice);
        return () => {
            stopped = true;
            window.clearTimeout(timer);
        };
    }, []);
    return notice;
}

/** The first-boot notice under the bar, on every page (PAIRING-65); nothing when there is none. */
export function FirstBootBanner() {
    const notice = useFirstBoot();
    if (notice === null) return null;
    return (
        <div className="unsupported-game first-boot" role="status">
            <p>{notice}</p>
        </div>
    );
}
