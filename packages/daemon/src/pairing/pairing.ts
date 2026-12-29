import type http from 'node:http';
import type { Duplex } from 'node:stream';
import {
    PairingClaimBodySchema,
    PairingIdBodySchema,
    PairingSpendBodySchema,
    type PairingCode,
    type PairingView,
} from '@gameslate/sdk';
import { CROSS_ORIGIN, fromOwnPage, isThisComputer } from '../network/access.js';
import { ZodError } from 'zod';
import { abortedBody, readRequestBody } from '../config/boundaries.js';
import { monotonicMs, wallClockMs } from '@gameslate/sources';
import { landingLink, secureLink, type NetworkAccess } from '../network/network-access.js';
import { DEVICE_COOKIE, DEVICE_LIFETIME_MS, PairingStore, type PairedDevice } from './store.js';
import { makeMainRoute } from './make-main-route.js';
import type { Route, Who } from '../http/routes.js';
import { wayOf } from '../tls/landing-routes.js';
import { RESET_PAGE_PATH, serveResetPage } from './reset-page.js';
import { FirstBoot } from './first-boot.js';
import { noScreenSentence } from '../cli/install-open.js';

/** The PC's page asks it on opening (PAIRING-65). */
export const FIRST_BOOT_PATH = '/api/first-boot';

/*
 * Pairing (docs/specs/pairing.md): who may change what the PC runs or reads.
 *
 *   GET  /api/pairing          who is asking; on the PC's own page, the devices and pending codes
 *   POST /api/pairing/add      {}       Add a device: a one-time code         primary, the PC
 *   POST /api/pairing/cancel   { id }   cancel a pending code                 primary, the PC
 *   POST /api/pairing/remove   { id }   remove a device, closing its sockets  primary, the PC
 *   POST /api/pairing/main     { id }   make a paired device the primary device (PAIRING-79)  the PC only
 *   POST /api/pairing/reset    {}       Factory reset: every device, the primary one too, and every code goes   primary, the PC
 *   POST /api/pairing/pair     { code } spend a code: sets the device cookie  over TLS only
 *   POST /api/pairing/claim    {}       the first load makes the primary      once (PAIRING-59)
 *   POST /api/first-boot       whether a reset started on the PC awaits its page (PAIRING-65)  the PC only
 *   GET  /reset-pairing        the Steam shortcut's Factory reset page (PAIRING-19)  the PC only
 *
 * The primary is the first device to load GameSlate (the maintainer, 2026-12-22, #194): the PC's
 * own page, or a device over TLS with its own key. Only it and the PC manage devices
 * (PAIRING-27, 60): those routes are `who: 'primary'`, refused to the rest by `handleHttp`.
 * Every route is taken only from GameSlate's own page (`fromOwnPage`).
 */

/** Who a request comes from (PAIRING-10, 16): the PC itself, a paired device over TLS, or any
 * other device. */
export type Asker =
    | { kind: 'pc' }
    | { kind: 'paired'; device: PairedDevice; secret: string }
    | { kind: 'unpaired' };

/** The refusal for a change only a paired device or the PC may make (PAIRING-16). */
export const ONLY_PAIRED = 'Only a paired device can do this';
/** The refusal for managing devices to any but the primary device and the PC (PAIRING-27, 60). */
export const ONLY_PRIMARY =
    'Only the primary device, or GameSlate on the PC itself, can do this: open it there.';
/** The one line the start prints when it removes the devices paired before the primary device
 * existed (PAIRING-66). */
export const MIGRATED_NOTICE =
    'GameSlate has a primary device now, so every device paired before was removed once: the first device to open GameSlate becomes the primary device.';
/** A claim after GameSlate has a primary device (PAIRING-59). */
export const ALREADY_CLAIMED = 'GameSlate already has a primary device.';
/** The refusal for what only the PC may do: uninstalling, the certificate, the PC's page. */
export const ONLY_PC = 'Only GameSlate on the PC itself can do this: open it in the PC’s browser.';
/** A spent, cancelled, expired or wrong code (PAIRING-11): one line for all of them, so a guesser
 * learns nothing (PAIRING-132). */
export const CODE_REFUSED =
    "That code didn't work. Check the eight digits, or get a new code on the PC.";

/* the cookie lasts as long as the PC keeps the device, the browsers' 400-day cap (PAIRING-15) */
const COOKIE_MAX_AGE_S = DEVICE_LIFETIME_MS / 1000;
const MAX_BODY_CHARS = 200;

/** Why `asker` may not use a route or send a message marked `who`, or null when it may
 * (PAIRING-16, 27, 60). */
export function refusalFor(who: Who, asker: Asker): string | null {
    switch (who) {
        case 'anyone':
            return null;
        case 'paired':
            return asker.kind === 'unpaired' ? ONLY_PAIRED : null;
        case 'primary':
            return asker.kind === 'pc' || (asker.kind === 'paired' && asker.device.main)
                ? null
                : ONLY_PRIMARY;
        case 'pc':
            return asker.kind === 'pc' ? null : ONLY_PC;
    }
}

/** The device cookie's value in a Cookie header, or undefined. */
export function deviceCookieOf(header: string | undefined): string | undefined {
    if (header === undefined) return undefined;
    for (const part of header.split(';')) {
        const at = part.indexOf('=');
        if (at < 0) continue;
        if (part.slice(0, at).trim() === DEVICE_COOKIE) return part.slice(at + 1).trim();
    }
    return undefined;
}

/** The Set-Cookie that pairs this device (PAIRING-26). */
export function deviceCookie(secret: string): string {
    return `${DEVICE_COOKIE}=${secret}; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=${COOKIE_MAX_AGE_S}`;
}

export interface PairingOptions {
    store: PairingStore;
    /** the https app and landing links a new device opens, or null while other devices may not
     * connect */
    links: () => { secure: string; landing: string } | null;
    /** the port GameSlate listens on: the Steam shortcut's page says the PC's own link */
    port: () => number;
}

/** The daemon's pairing, its devices kept in `configDir`. Add a device's links point at the
 * https app and the landing page while other devices may connect (PAIRING-11). */
export function daemonPairing(
    configDir: string,
    network: () => Pick<NetworkAccess, 'isOn' | 'httpsName' | 'port'>,
): Pairing {
    return new Pairing({
        store: new PairingStore({ configDir, now: wallClockMs, monotonic: monotonicMs }),
        port: () => network().port,
        links: () => {
            const { isOn, httpsName, port } = network();
            if (!isOn || httpsName === null) return null;
            return {
                secure: secureLink(httpsName, port),
                landing: landingLink(httpsName, port),
            };
        },
    });
}

export class Pairing {
    /* each paired device's open connections, closed when it's removed (PAIRING-14) */
    private readonly sockets = new Map<string, Set<Duplex>>();
    /** whether a reset started on the PC has not yet been told to the PC's page (PAIRING-65) */
    readonly firstBoot = new FirstBoot();
    /* the live connections of devices not paired yet, found again by address and browser when one
     * of them claims or pairs, so its connection reopens at its new level (PAIRING-59) */
    private readonly unpaired = new Set<{ socket: Duplex; address?: string; agent?: string }>();

    constructor(private readonly opts: PairingOptions) {}

    /**
     * Who is asking. A paired device is one whose cookie came over TLS: the cookie is `Secure`,
     * and over plain http it could only have come from a rewritten page. Its connection is kept
     * to close at Remove.
     */
    askerOf(req: Pick<http.IncomingMessage, 'headers' | 'socket'>): Asker {
        if (isThisComputer(req)) return { kind: 'pc' };
        if (wayOf(req) !== 'tls') return { kind: 'unpaired' };
        const secret = deviceCookieOf(req.headers.cookie);
        const device = this.opts.store.deviceFor(secret);
        if (device === null || secret === undefined) {
            this.keepUnpairedSocket(req);
            return { kind: 'unpaired' };
        }
        this.keepSocket(device.id, req.socket);
        return { kind: 'paired', device, secret };
    }

    /** Factory reset (PAIRING-18, 62): every device, the primary one too, and every pending code
     * goes, and every connection closes. Asked first by its caller: the PC's page, the command,
     * the tray, the Steam page, the primary device's page: every entry point does the same
     * (decision 7); `asked` is the page's response on the route, answered before its connection
     * closes. A store that can't be written throws before anything changes, connections
     * included. */
    reset(asked?: http.ServerResponse): void {
        this.opts.store.reset();
        for (const id of [...this.sockets.keys()]) this.closeSockets(id, asked);
    }

    /** A reset started on the PC (the tray, the command, the Steam page: PAIRING-62): the reset,
     * then the PC's page is to say so on its next opening (PAIRING-65). A reset that throws
     * marks nothing. */
    resetByPc(asked?: http.ServerResponse): void {
        this.reset(asked);
        this.firstBoot.mark();
    }

    /** The link another device opens (PAIRING-05), while other devices may connect, else null. */
    shareLink(): string | null {
        return this.opts.links()?.landing ?? null;
    }

    /** PAIRING-66: at start, before anything listens. Whether it removed the devices. */
    migrateToFirstDevice(): boolean {
        return this.opts.store.migrateToFirstDevice();
    }

    routes(): Route[] {
        const managing: Record<
            string,
            (body: unknown, res: http.ServerResponse, asker: Asker) => void
        > = {
            '/api/pairing/add': (_body, res) => this.add(res),
            '/api/pairing/cancel': (body, res, asker) => {
                this.opts.store.cancelCode(PairingIdBodySchema.parse(body).id);
                reply(res, 200, this.viewFor(asker));
            },
            '/api/pairing/remove': (body, res, asker) => {
                const { id } = PairingIdBodySchema.parse(body);
                /* a stray tap can't lock the primary device out: Factory reset is its way out */
                if (this.opts.store.isMain(id))
                    return reply(res, 409, {
                        error: "The primary device can't be removed. Factory reset removes every device.",
                    });
                this.opts.store.remove(id);
                this.closeSockets(id);
                reply(res, 200, this.viewFor(asker));
            },
            '/api/pairing/reset': (_body, res, asker) => {
                if (asker.kind === 'pc') this.resetByPc(res);
                else this.reset(res);
                /* the primary device asked and is gone: its answer is an unpaired device's, with no
                 * primary device yet */
                reply(res, 200, this.viewFor(asker.kind === 'pc' ? asker : { kind: 'unpaired' }));
            },
        };
        return [
            {
                method: 'GET',
                path: '/api/pairing',
                /* each asker gets its own answer (answerView) */
                who: 'anyone',
                handle: (req, res) => {
                    if (!fromOwnPage(req)) return reply(res, 403, { error: CROSS_ORIGIN });
                    this.answerView(req, res);
                },
            },
            ...Object.entries(managing).map(([path, run]): Route => ({
                method: 'POST',
                path,
                who: 'primary',
                handle: (req, res) => {
                    if (!fromOwnPage(req)) return reply(res, 403, { error: CROSS_ORIGIN });
                    /* `who` refused it already in the daemon; kept so a server that skips the
                     * gate (a test's) still can't manage devices */
                    const asker = this.askerOf(req);
                    const refusal = refusalFor('primary', asker);
                    if (refusal !== null) return reply(res, 403, { error: refusal });
                    void this.withBody(req, res, body => run(body, res, asker));
                },
            })),
            this.firstBootRoute(),
            makeMainRoute(this, this.opts.store, ONLY_PC),
            {
                method: 'GET',
                path: RESET_PAGE_PATH,
                /* the Steam shortcut's page (PAIRING-19): what pairing holds is the PC's alone */
                who: 'pc',
                handle: (req, res) => {
                    /* `who` refused it already in the daemon; kept as on the PC's routes above */
                    if (!isThisComputer(req)) return reply(res, 403, { error: ONLY_PC });
                    this.serveResetPage(res);
                },
            },
            {
                method: 'POST',
                path: '/api/pairing/pair',
                /* how a device becomes paired: over TLS only, below */
                who: 'anyone',
                handle: (req, res) => {
                    if (!fromOwnPage(req)) return reply(res, 403, { error: CROSS_ORIGIN });
                    /* never over plain http: a page in the middle could read it (PAIRING-12) */
                    if (wayOf(req) !== 'tls')
                        return reply(res, 403, {
                            error: 'A pairing code is taken only over the secure address.',
                        });
                    void this.withBody(req, res, body => this.spend(req, res, body));
                },
            },
            this.claimRoute(),
        ];
    }

    /* the Steam shortcut's page: what pairing holds, and, once it has reset, PAIRING-52's words
     * in place of an opened browser (PAIRING-65) */
    private serveResetPage(res: http.ServerResponse): void {
        const held = {
            devices: this.opts.store.devices().length,
            pending: this.opts.store.pendingCodes().length,
            pcIsMain: this.opts.store.main().kind === 'pc',
        };
        serveResetPage(res, held, noScreenSentence(this.opts.port(), this.shareLink()));
    }

    /* the PC's own page asks once on opening whether GameSlate was just reset (PAIRING-65) */
    private firstBootRoute(): Route {
        return {
            /* a POST, because answering clears the flag: a GET that carries no Origin (an <img> on
             * any page in the PC's browser) would clear it for the page that should read it */
            method: 'POST',
            path: FIRST_BOOT_PATH,
            who: 'pc',
            handle: (req, res) => {
                if (!fromOwnPage(req)) return reply(res, 403, { error: CROSS_ORIGIN });
                if (!isThisComputer(req)) return reply(res, 403, { error: ONLY_PC });
                void this.withBody(req, res, () =>
                    reply(res, 200, { reset: this.firstBoot.take() }),
                );
            },
        };
    }

    /* the first load's claim: the daemon takes one and refuses the rest (PAIRING-59) */
    private claimRoute(): Route {
        return {
            method: 'POST',
            path: '/api/pairing/claim',
            who: 'anyone',
            handle: (req, res) => {
                if (!fromOwnPage(req)) return reply(res, 403, { error: CROSS_ORIGIN });
                void this.withBody(req, res, body => this.claim(req, res, body));
            },
        };
    }

    private answerView(req: http.IncomingMessage, res: http.ServerResponse): void {
        const asker = this.askerOf(req);
        if (asker.kind !== 'paired') return reply(res, 200, this.viewFor(asker));
        /* the one answer that renews the cookie: never cached, and asked by the app on opening
         * and on each reconnect (PAIRING-15, 40), so a device in use outlives the browser's
         * 400-day cap */
        reply(res, 200, this.viewFor(asker), { 'Set-Cookie': deviceCookie(asker.secret) });
    }

    /** What `asker` is shown of pairing: the PC's page and the primary device see the devices and
     * pending codes; any other device only whether GameSlate has a primary device, which tells a
     * page that it may claim (PAIRING-59, 64). */
    viewFor(asker: Asker): PairingView {
        const main = this.opts.store.main();
        switch (asker.kind) {
            case 'pc':
                return { asker: 'pc', ...this.managed(), main: main.kind };
            case 'paired':
                return this.viewOfPaired(asker.device);
            case 'unpaired':
                return { asker: 'unpaired', hasMain: main.kind !== 'none' };
        }
    }

    private viewOfPaired(device: PairedDevice): PairingView {
        return device.main
            ? { asker: 'primary', name: device.name, ...this.managed() }
            : {
                  asker: 'paired',
                  name: device.name,
                  hasMain: this.opts.store.main().kind !== 'none',
              };
    }

    private managed() {
        return {
            devices: this.opts.store.devices().map(d => ({
                ...d,
                connected: (this.sockets.get(d.id)?.size ?? 0) > 0,
            })),
            pending: this.opts.store.pendingCodes().map(p => ({
                id: p.id,
                expiresInS: Math.ceil(p.expiresInMs / 1000),
                typedUsedUp: p.typedUsedUp,
            })),
        };
    }

    /* The first load makes the primary (PAIRING-59). The PC's own page claims with no key; a
     * device claims over TLS only, where its cookie can be set, with a key as a pairing's. The
     * claim is in pairing.json before the answer; a failed write claims nothing. */
    private claim(req: http.IncomingMessage, res: http.ServerResponse, body: unknown): void {
        const { touch } = PairingClaimBodySchema.parse(body);
        const asker = this.askerOf(req);
        const device = asker.kind === 'paired' ? asker.device : null;
        if (asker.kind !== 'pc' && wayOf(req) !== 'tls')
            return reply(res, 403, {
                error: 'GameSlate is claimed only over the secure address.',
            });
        const outcome =
            asker.kind === 'pc'
                ? this.opts.store.claimForPc()
                : this.opts.store.claimForDevice(req.headers['user-agent'], device, touch);
        if (outcome.kind === 'taken') return reply(res, 409, { error: ALREADY_CLAIMED });
        if (outcome.device === null) return reply(res, 200, this.viewFor(asker));
        this.reconnect(req, outcome.device.id);
        reply(
            res,
            200,
            this.viewOfPaired(outcome.device),
            outcome.secret === null ? {} : { 'Set-Cookie': deviceCookie(outcome.secret) },
        );
    }

    private add(res: http.ServerResponse): void {
        const links = this.opts.links();
        if (links === null)
            return reply(res, 409, {
                error: 'Turn on "Let other devices on this network connect" first.',
            });
        const made = this.opts.store.addCode();
        const answer: PairingCode = {
            id: made.id,
            /* in the fragment: a browser never sends it in a request (PAIRING-12) */
            link: `${links.secure}#pair=${made.code}`,
            /* shown only to the page that pressed Add a device, and to `gameslate pairing`
             * (PAIRING-76) */
            shortCode: made.shortCode,
            landingLink: links.landing,
            expiresInS: Math.ceil(made.expiresInMs / 1000),
        };
        reply(res, 200, answer);
    }

    private spend(req: http.IncomingMessage, res: http.ServerResponse, body: unknown): void {
        const { code, touch } = PairingSpendBodySchema.parse(body);
        /* the throttle counts by address: a socket with none (already closed) spends nothing */
        const address = req.socket.remoteAddress;
        if (address === undefined) return reply(res, 400, { error: 'the connection closed' });
        const outcome = this.opts.store.spendCode(code, address, req.headers['user-agent'], touch);
        if (outcome.kind === 'slowed')
            return reply(res, 429, {
                error: `Too many wrong pairing codes from this device: try again in ${Math.ceil(outcome.retryInMs / 60_000)} minutes.`,
            });
        if (outcome.kind === 'refused') return reply(res, 403, { error: CODE_REFUSED });
        this.reconnect(req, outcome.device.id);
        reply(res, 200, this.viewOfPaired(outcome.device), {
            'Set-Cookie': deviceCookie(outcome.secret),
        });
    }

    /* a body that isn't JSON, or isn't the route's shape, is the client's: 400, never a throw */
    async withBody(
        req: http.IncomingMessage,
        res: http.ServerResponse,
        run: (body: unknown) => void,
    ): Promise<void> {
        let body: Awaited<ReturnType<typeof readRequestBody>>;
        try {
            body = await readRequestBody(req, MAX_BODY_CHARS);
        } catch (e) {
            /* Recovered: a body that could not be read is answered by abortedBody, which replies
             * for that failure */
            return abortedBody(res)(e);
        }
        if (body.kind === 'too-large') return reply(res, 413, { error: 'too large' });
        let json: unknown;
        try {
            json = JSON.parse(body.text || '{}');
        } catch {
            /* Recovered: a body that is not JSON is answered with 400 */
            return reply(res, 400, { error: 'invalid body' });
        }
        try {
            run(json);
        } catch (e) {
            if (e instanceof ZodError) return reply(res, 400, { error: 'invalid body' });
            /* Reported: the paired-devices file couldn't be written: answered 500 with a fixed
             * sentence, never a crash of the daemon; its path stays in the PC's log, out of a
             * device's answer */
            console.warn(`pairing: ${e instanceof Error ? e.message : String(e)}`);
            reply(res, 500, { error: "GameSlate couldn't save its paired devices." });
        }
    }

    private keepSocket(deviceId: string, socket: Duplex): void {
        let open = this.sockets.get(deviceId);
        if (open === undefined) {
            open = new Set();
            this.sockets.set(deviceId, open);
        }
        if (open.has(socket)) return;
        open.add(socket);
        socket.once('close', () => {
            open.delete(socket);
            if (open.size === 0 && this.sockets.get(deviceId) === open)
                this.sockets.delete(deviceId);
        });
    }

    private keepUnpairedSocket(req: Pick<http.IncomingMessage, 'headers' | 'socket'>): void {
        if (req.headers.upgrade?.toLowerCase() !== 'websocket') return;
        const entry = {
            socket: req.socket,
            address: req.socket.remoteAddress,
            agent: req.headers['user-agent'],
        };
        this.unpaired.add(entry);
        req.socket.once('close', () => this.unpaired.delete(entry));
    }

    /* A WebSocket's level is fixed when it opens, so a device that claims or pairs closes its own
     * live connections (the ones of its address and browser that had no key, and its own) and the
     * page opens them again at its new level. The connection the answer rides on stays. */
    private reconnect(req: http.IncomingMessage, deviceId: string): void {
        for (const entry of this.unpaired) {
            if (
                entry.address === req.socket.remoteAddress &&
                entry.agent === req.headers['user-agent']
            )
                entry.socket.destroy();
        }
        for (const socket of this.sockets.get(deviceId) ?? [])
            if (socket !== req.socket) socket.destroy();
        this.keepSocket(deviceId, req.socket);
    }

    /* `answering` is the response being sent: its connection closes once the answer is out, not
     * before, so the page that asked is told (a device's own reset is its last request) */
    closeSockets(deviceId: string, answering?: http.ServerResponse): void {
        const open = this.sockets.get(deviceId);
        this.sockets.delete(deviceId);
        for (const socket of open ?? []) {
            if (answering !== undefined && socket === answering.socket)
                answering.once('finish', () => socket.end());
            else socket.destroy();
        }
    }
}

function reply(
    res: http.ServerResponse,
    status: number,
    body: unknown,
    headers: Record<string, string> = {},
): void {
    res.writeHead(status, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        ...headers,
    });
    res.end(JSON.stringify(body));
}
