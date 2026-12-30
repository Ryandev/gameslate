import type http from 'node:http';
import { PairingRenameBodySchema, type PairingView } from '@mabelguide/sdk';
import { CROSS_ORIGIN, fromOwnPage } from '../network/access.js';
import type { Route } from '../http/routes.js';
import { DEVICE_NAME_REFUSED, readTypedName } from './given-name.js';
import type { Asker } from './pairing.js';
import type { PairingStore } from './store.js';

/* POST /api/pairing/rename { id?, name } (PAIRING-137): a name for a paired device. The PC and the
 * primary device say which; any other paired device names itself, and which one that is comes from
 * its session, never from what it sends. */

/** How long a request's body may be, and what a longer one is answered. */
export interface BodyLimit {
    maxChars: number;
    status: number;
    error: string;
}

/* a pasted page of text is a name that breaks the rule, and is told so, not "too large" */
const NAME_LIMIT: BodyLimit = { maxChars: 2000, status: 400, error: DEVICE_NAME_REFUSED };

/** What the route needs of pairing. */
export interface DeviceNamer {
    askerOf: (req: http.IncomingMessage) => Asker;
    viewFor: (asker: Asker) => PairingView;
    withBody: (
        req: http.IncomingMessage,
        res: http.ServerResponse,
        run: (body: unknown) => void,
        limit: BodyLimit,
    ) => Promise<void>;
}

/** The refusals' sentences, given by pairing.ts (which this file may not import). */
export interface RenameRefusals {
    onlyPaired: string;
    onlyPrimary: string;
}

type Chosen = { kind: 'device'; id: string } | { kind: 'refused'; status: number; error: string };

/* which device `asker` may name with this body */
function chosenBy(asker: Asker, id: string | undefined, refusals: RenameRefusals): Chosen {
    switch (asker.kind) {
        case 'unpaired':
            return { kind: 'refused', status: 403, error: refusals.onlyPaired };
        case 'pc':
            return id === undefined
                ? { kind: 'refused', status: 400, error: 'invalid body' }
                : { kind: 'device', id };
        case 'paired':
            if (id === undefined) return { kind: 'device', id: asker.device.id };
            return asker.device.main
                ? { kind: 'device', id }
                : { kind: 'refused', status: 403, error: refusals.onlyPrimary };
    }
}

function reply(res: http.ServerResponse, status: number, body: unknown): void {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
}

export function renameRoute(
    pairing: DeviceNamer,
    store: Pick<PairingStore, 'rename'>,
    refusals: RenameRefusals,
): Route {
    return {
        method: 'POST',
        path: '/api/pairing/rename',
        who: 'paired',
        handle: (req, res) => {
            if (!fromOwnPage(req)) return reply(res, 403, { error: CROSS_ORIGIN });
            /* withBody answers every outcome itself: nothing is left to await */
            void pairing.withBody(
                req,
                res,
                body => {
                    const { id, name } = PairingRenameBodySchema.parse(body);
                    /* asked once the body is in: a device removed, or no longer the primary, while
                     * it was on its way names nothing */
                    const chosen = chosenBy(pairing.askerOf(req), id, refusals);
                    if (chosen.kind === 'refused')
                        return reply(res, chosen.status, { error: chosen.error });
                    const typed = readTypedName(name);
                    if (typed.kind === 'refused')
                        return reply(res, 400, { error: DEVICE_NAME_REFUSED });
                    const renamed = store.rename(
                        chosen.id,
                        typed.kind === 'name' ? typed.name : null,
                    );
                    if (!renamed)
                        return reply(res, 404, { error: "That device isn't paired any more." });
                    /* read again, so the device's own answer has its new name */
                    reply(res, 200, pairing.viewFor(pairing.askerOf(req)));
                },
                NAME_LIMIT,
            );
        },
    };
}
