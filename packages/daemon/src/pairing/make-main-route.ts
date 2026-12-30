import type http from 'node:http';
import { PairingIdBodySchema, type PairingView } from '@mabelguide/sdk';
import { CROSS_ORIGIN, fromOwnPage } from '../network/access.js';
import type { Route } from '../http/routes.js';
import type { Asker } from './pairing.js';
import type { Main, PairingStore } from './store.js';

/* POST /api/pairing/main { id } (PAIRING-79): the PC moves the primary device to another paired
 * device. The PC's alone, so a lost or broken primary device is not needed to replace it. */

/** What the route needs of pairing. */
export interface MainMover {
    askerOf: (req: http.IncomingMessage) => Asker;
    viewFor: (asker: Asker) => PairingView;
    closeSockets: (deviceId: string) => void;
    withBody: (
        req: http.IncomingMessage,
        res: http.ServerResponse,
        run: (body: unknown) => void,
    ) => Promise<void>;
}

function reply(res: http.ServerResponse, status: number, body: unknown): void {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
}

/* who the primary device was, as the list names it: id and name only (PAIRING-111) */
function demotedAs(view: PairingView, before: Main): { id: string; name: string } | null {
    if (before.kind !== 'device' || view.asker !== 'pc') return null;
    const old = view.devices.find(d => d.id === before.id);
    return old === undefined ? null : { id: old.id, name: old.name };
}

/** `onlyPc` is the refusal's sentence, given by pairing.ts (which this file may not import). */
export function makeMainRoute(
    pairing: MainMover,
    store: Pick<PairingStore, 'makeMain'>,
    onlyPc: string,
): Route {
    return {
        method: 'POST',
        path: '/api/pairing/main',
        who: 'pc',
        handle: (req, res) => {
            if (!fromOwnPage(req)) return reply(res, 403, { error: CROSS_ORIGIN });
            /* `who` refused it already in the daemon; kept as on the PC's other routes */
            const asker = pairing.askerOf(req);
            if (asker.kind !== 'pc') return reply(res, 403, { error: onlyPc });
            /* withBody answers every outcome itself: nothing is left to await */
            void pairing.withBody(req, res, body => {
                const { id } = PairingIdBodySchema.parse(body);
                const outcome = store.makeMain(id);
                /* one write moved it: both devices' connections close, so their pages ask again
                 * and find their new level (PAIRING-40) */
                if (outcome.kind === 'made') {
                    pairing.closeSockets(id);
                    if (outcome.before.kind === 'device') pairing.closeSockets(outcome.before.id);
                }
                switch (outcome.kind) {
                    case 'not-paired':
                        return reply(res, 404, { error: "That device isn't paired any more." });
                    case 'already':
                        return reply(res, 409, {
                            error: 'That device is already the primary device.',
                        });
                    case 'made': {
                        const view = pairing.viewFor(asker);
                        return reply(res, 200, { view, before: demotedAs(view, outcome.before) });
                    }
                }
            });
        },
    };
}
