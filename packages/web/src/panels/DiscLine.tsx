import { useEffect, useState } from 'react';
import { discMessage, DiscResponseSchema, type DiscStatus } from '@gameslate/sdk';

/*
 * The game disc the PC reads on Windows (docs/specs/windows-installer.md, DISC-02, 03): found by
 * itself, named by the player's setting, or where to put it. Nothing shows where the PC doesn't
 * look for a disc (anywhere but Windows).
 */

/** What the PC said about its disc: `undefined` while asked, `null` where it looks for none. */
export type DiscRead = DiscStatus | null | undefined | { failed: true };

/* asked again at the PC's own search pace (DISC-01), so a disc put in is seen without a reload */
const DISC_ASK_MS = 10_000;

/** The PC's disc, asked while the page shows and again every DISC_ASK_MS, and at once when the
 * connection comes back (`live`). */
export function useDisc(live: boolean): DiscRead {
    const [disc, setDisc] = useState<DiscRead>(undefined);
    useEffect(() => {
        let stopped = false;
        const ask = () =>
            fetch('/api/disc', { cache: 'no-store' })
                .then(async r => {
                    if (!r.ok) throw new Error(`HTTP ${r.status}`);
                    const { disc: read } = DiscResponseSchema.parse(await r.json());
                    if (!stopped) setDisc(read);
                })
                .catch((e: unknown) => {
                    console.warn('[disc]', e);
                    if (!stopped) setDisc({ failed: true });
                });
        void ask();
        const timer = setInterval(() => void ask(), DISC_ASK_MS);
        return () => {
            stopped = true;
            clearInterval(timer);
        };
    }, [live]);
    return disc;
}

/** The disc line, each thing said in one place: a problem (none, several, a named file not
 * there) beside the QR code (`show="problems"`), the disc read in Connection (`show="read"`),
 * with a failed ask said there only while connected (offline is already said above it). */
export function DiscLine({
    disc,
    show,
    live = true,
}: {
    disc: DiscRead;
    show: 'problems' | 'read';
    live?: boolean;
}) {
    if (disc === undefined || disc === null) return null;
    if ('failed' in disc)
        return show === 'read' && live ? (
            <p className="disc-line">The PC didn&apos;t say which game disc it reads.</p>
        ) : null;
    const problem =
        disc.kind === 'none' ||
        disc.kind === 'several' ||
        disc.kind === 'cant-tell' ||
        (disc.kind === 'named' && !disc.there);
    if ((show === 'problems') !== problem) return null;
    return (
        <p className={`disc-line${problem ? ' disc-line-problem' : ''}`} role="status">
            {discMessage(disc)}
        </p>
    );
}
