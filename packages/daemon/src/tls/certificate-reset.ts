import type http from 'node:http';
import { z } from 'zod';
import { AuthorityCheckSchema } from '@gameslate/sdk';
import { CROSS_ORIGIN, fromOwnPage, isThisComputer } from '../network/access.js';
import { abortedBody, readRequestBody } from '../config/boundaries.js';
import { ONLY_PC } from '../pairing/pairing.js';
import type { Route } from '../http/routes.js';

/*
 * `gameslate certificate reset` (docs/specs/pairing.md, PAIRING-35): the command asks the
 * GameSlate running on this computer through loopback, as `gameslate pairing reset` does, and
 * the running copy makes the new certificates and serves them at once, with no restart. Only the
 * PC itself may ask (`isThisComputer`): never a device on the network, paired or not.
 */

export const CERTIFICATE_RESET_PATH = '/api/certificate/reset';
const MAX_BODY_CHARS = 100;

/** The answer to a reset: the new GameSlate's certificate as a device lists and checks it,
 * what it replaced (ReplacedAuthority: none, one that couldn't be read, or its name), and the
 * landing link a device opens to install the new one (null while other devices can't
 * connect). */
export const CertificateResetSchema = z
    .object({
        made: AuthorityCheckSchema.extend({ name: z.string() }).strict(),
        replaced: z.discriminatedUnion('kind', [
            z.object({ kind: z.literal('none') }).strict(),
            z.object({ kind: z.literal('unreadable'), why: z.string() }).strict(),
            z.object({ kind: z.literal('named'), name: z.string() }).strict(),
        ]),
        landing: z.string().nullable(),
    })
    .strict();
export type CertificateReset = z.infer<typeof CertificateResetSchema>;

/** The command sends `{}`: anything else is refused before anything changes. */
const ResetBodySchema = z.object({}).strict();

/** The reset's route: `reset` makes the new certificates and says what it made; it throws, in
 * words for the player, when it can't (whether the old ones stay is its error's to say). */
export function certificateResetRoutes(reset: () => CertificateReset): Route[] {
    return [
        {
            method: 'POST',
            path: CERTIFICATE_RESET_PATH,
            who: 'pc',
            handle: (req, res) => {
                if (!fromOwnPage(req)) return reply(res, 403, { error: CROSS_ORIGIN });
                /* `who` refused it already in the daemon; kept so a server that skips the gate
                 * (a test's) still can't reset */
                if (!isThisComputer(req)) return reply(res, 403, { error: ONLY_PC });
                void answer(req, res, reset);
            },
        },
    ];
}

async function answer(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    reset: () => CertificateReset,
): Promise<void> {
    let body: Awaited<ReturnType<typeof readRequestBody>>;
    try {
        body = await readRequestBody(req, MAX_BODY_CHARS);
    } catch (e) {
        /* Recovered: a body that could not be read is answered by abortedBody, which replies for
         * that failure */
        return abortedBody(res)(e);
    }
    if (body.kind === 'too-large') return reply(res, 413, { error: 'too large' });
    if (!ResetBodySchema.safeParse(parseJson(body.text)).success)
        return reply(res, 400, { error: 'invalid body' });
    let made: CertificateReset;
    try {
        made = reset();
    } catch (e) {
        /* Reported: the answer goes only to the PC (loopback), so the reason may name its files */
        const why = e instanceof Error ? e.message : String(e);
        console.warn(`[gameslate] the certificate reset failed: ${why}`);
        return reply(res, 500, { error: why });
    }
    reply(res, 200, made);
}

function parseJson(text: string): unknown {
    try {
        return JSON.parse(text || '{}');
    } catch {
        /* Recovered: an unparseable body is returned as null, which the caller refuses as an
         * invalid request */
        return null;
    }
}

function reply(res: http.ServerResponse, status: number, body: unknown): void {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
}
