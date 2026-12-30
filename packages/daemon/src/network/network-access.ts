import type { EventEmitter } from 'node:events';
import type http from 'node:http';
import os from 'node:os';
import { finished } from 'node:stream/promises';
import {
    NetworkAccessBodySchema,
    guard,
    type AuthorityCheck,
    type NetworkAccessBody,
    type NetworkAccessResponse,
} from '@gameslate/sdk';
import { WINDOWS_PROGRAMS, type WindowsProgram } from '../attach/windows-programs.js';
import { CROSS_ORIGIN, fromOwnPage, isThisComputer, type AskingRequest } from './access.js';
import { readRequestBody } from '../config/boundaries.js';
import { saveLanAccess } from '../config/daemon-config.js';
import { isLoopbackAddress, Listeners, listenAddresses } from './listeners.js';
import { findPrimaryLanIp, getPrimaryLanIp, startMdnsResponder } from './mdns.js';
import type { Route } from '../http/routes.js';
import type { DaemonOptions } from '../server.js';
import { currentOs, wallClockMs, type OsNetwork } from '@gameslate/sources';
import { CertificateStore } from '../tls/certificate-store.js';
import { findAvahiName, keptAvahiName, runCommand } from '../tls/https-name.js';
import { HttpsService } from '../tls/https-service.js';
import { certificateResetRoutes, type CertificateReset } from '../tls/certificate-reset.js';
import type { HttpsFacts } from '../tls/landing-routes.js';

/*
 * Settings → Share with another device's "Let other devices on this network connect"
 * (docs/specs/network-access.md; the maintainer, 2026-12-18). Off, the default on every system,
 * GameSlate listens on loopback only. On, it listens on the network and answers mDNS.
 *
 *   GET  /api/network            the switch, and the link a phone opens while it's on
 *   POST /api/network  { lan }   on only from GameSlate on this computer (`isThisComputer`:
 *                                its socket and Host are loopback, no proxy header); off from
 *                                any device
 *
 * Both from GameSlate's own page only (`fromOwnPage`), to this machine's names (`allowsHost`).
 */

/** The service's setting that keeps the switch on: the gaming PC, whose own browser is on the
 * TV and not yet checked to open GameSlate, so a device that turned it off might find no way
 * back on (`deploy/gameslate.service`). */
export const NETWORK_ACCESS_ENV = 'GAMESLATE_NETWORK_ACCESS';
const FIXED_ON = 'always';

/** Whether the service keeps the switch on (NETWORK-08). Unset or empty: the switch decides.
 * Any other value is a typo that would quietly leave the PC unreachable: it throws. */
export function fixedOnByEnv(env: Readonly<Record<string, string | undefined>>): boolean {
    const raw = env[NETWORK_ACCESS_ENV];
    if (raw === undefined || raw === '') return false;
    if (raw === FIXED_ON) return true;
    throw new Error(
        `${NETWORK_ACCESS_ENV}=${raw} isn't a setting: it takes "${FIXED_ON}" (other devices may always connect), or leave it unset for the Settings switch.`,
    );
}

const MAX_BODY_CHARS = 100;

/** The code the refusal for want of a primary device carries, for the PC's own page to act on (it
 * reads who it is again and claims): never the words, which are the player's. */
export const NO_PRIMARY_CODE = 'no-primary-device';

/** Why the network is not turned on while GameSlate has no primary device (FIRSTRUN-04): the first
 * device to claim would become it, and that must be the PC's own page, not whoever is on the
 * network first. The page claims, then its button does the rest. */
export const NO_MAIN_TO_LET_IN =
    "GameSlate has no primary device yet, so it can't let other devices in: open GameSlate on this computer first.";

/** The link another device opens (PAIRING-05): the landing page on the one https name, plain
 * http, which every device can open before it has GameSlate's certificate. Throws before https
 * has started, which is before the network is let in. */
export function landingLink(httpsName: string | null, port: number): string {
    guard(httpsName !== null, "there is no link yet: https hasn't started");
    return `http://${httpsName}:${port}/`;
}

/** The https app on the one https name (PAIRING-20), on the same port as the landing page.
 * Throws before https has started. */
export function secureLink(httpsName: string | null, port: number): string {
    guard(httpsName !== null, "there is no secure link yet: https hasn't started");
    return `https://${httpsName}:${port}/`;
}

/** What Share and `gameslate status` say while the minute check fails (PAIRING-39): the
 * reason is in the PC's log, not here. */
export function checkProblemOf(secure: string): string {
    return `GameSlate couldn't check this PC's secure address just now, so it keeps using ${secure}. It tries again every minute.`;
}

/** The landing page by address (PAIRING-36), for a device that can't resolve `.local` names
 * (Android behind a VPN, Firefox for Android), or null when the PC has no home address. */
export function addressLink(address: string | null, port: number): string | null {
    if (address === null) return null;
    return `http://${address.includes(':') ? `[${address}]` : address}:${port}/`;
}

/** The daemon's https (PAIRING-01): its certificates in `opts.configDir`, its name avahi's or
 * GameSlate's own (https-name.ts), each request given to `serve`. */
export function daemonHttps(
    opts: Pick<DaemonOptions, 'configDir' | 'pcNames'>,
    daemon: { serve: (server: EventEmitter) => void; mdnsFqdn: string },
): HttpsService {
    const avahi = keptAvahiName(() => findAvahiName(runCommand));
    const names =
        opts.pcNames ??
        (async () => ({
            httpsName: (await avahi()) ?? daemon.mdnsFqdn,
            ip: await findPrimaryLanIp(),
        }));
    return new HttpsService({
        store: new CertificateStore({
            configDir: opts.configDir,
            systemHostname: os.hostname(),
            now: wallClockMs,
        }),
        mdnsFqdn: daemon.mdnsFqdn,
        names,
        setup: daemon.serve,
        log: line => console.warn(line),
    });
}

/** The daemon's switch: its listeners on `opts.port`, each server given `serve`, TLS
 * connections to `https`, saved in `opts.configDir`, answering mDNS for `mdnsFqdn` while on. */
export function daemonNetwork(
    opts: Pick<DaemonOptions, 'port' | 'configDir' | 'network' | 'startMdns' | 'pcNames'>,
    daemon: {
        serve: (server: EventEmitter) => void;
        mdnsFqdn: string;
        /** whether GameSlate has a primary device (PAIRING-59) */
        hasMain?: () => boolean;
    },
    /** the core's list of Windows games: a test gives its own */
    windowsPrograms: readonly WindowsProgram[] = WINDOWS_PROGRAMS,
): NetworkAccess {
    const https = daemonHttps(opts, daemon);
    const startMdns = opts.startMdns ?? startMdnsResponder;
    const log = (line: string) => console.warn(line);
    /* TLS is answered only while other devices may connect: off, a handshake is closed */
    const secure = () => (access.isOn ? https.secureServer : null);
    const access: NetworkAccess = new NetworkAccess({
        saved: opts.network.saved,
        fixed: opts.network.fixed,
        loopbackOnly: opts.network.loopbackOnly === true,
        ...(daemon.hasMain ? { hasMain: daemon.hasMain } : {}),
        listeners: new Listeners(daemon.serve, opts.port, log, { secure }),
        https,
        save: lan => saveLanAccess(opts.configDir, lan),
        startMdns: () => startMdns(daemon.mdnsFqdn, getPrimaryLanIp),
        link: () => landingLink(https.httpsName, access.port),
        secureLink: () => secureLink(https.httpsName, access.port),
        addressLink: () => addressLink(https.address, access.port),
        pcOs: () => currentOs().network.pcOs,
        windowsGames: () => windowsPrograms.length > 0,
        log,
    });
    return access;
}

/** What the switch needs of the listeners (listeners.ts; a test's stand-in fails on cue). */
export type SwitchListeners = Pick<
    Listeners,
    'listenOn' | 'closeOutsideLoopback' | 'close' | 'listeningPort'
>;

export interface NetworkAccessOptions {
    /** the switch as saved (config.json's lanAccess) */
    saved: boolean;
    /** kept on by the service (`fixedOnByEnv`) */
    fixed: boolean;
    /** never on: the developer build (this computer only) */
    loopbackOnly?: boolean;
    /** whether GameSlate has a primary device: other devices are let in only then (FIRSTRUN-04).
     * Unset where pairing is not part of what is run. */
    hasMain?: () => boolean;
    listeners: SwitchListeners;
    /** https for the network (PAIRING-01): started before the network is listened on, its
     * minute checks stopped when it's shut out */
    https: Pick<
        HttpsService,
        | 'start'
        | 'stop'
        | 'httpsName'
        | 'facts'
        | 'checkFailed'
        | 'findAuthorityCheck'
        | 'resetCertificate'
    >;
    /** saves the switch; throws when it can't (`saveLanAccess`) */
    save: (lan: boolean) => void;
    /** starts the mDNS responder; returns its stop */
    startMdns: () => () => void;
    /** the address a phone opens (`landingLink`) */
    link: () => string;
    /** the same by the PC's address (`addressLink`), or null */
    addressLink: () => string | null;
    /** the https app (`secureLink`) */
    secureLink: () => string;
    /** what the PC is, asked when the switch is shown (the OS is picked by then) */
    pcOs: () => OsNetwork['pcOs'];
    /** whether the core lists any Windows game (an absent one says none) */
    windowsGames?: () => boolean;
    log: (line: string) => void;
}

type Socket = { remoteAddress?: string | undefined };

export class NetworkAccess {
    private lan: boolean;
    private stopMdns: (() => void) | null = null;
    /* an address GameSlate should listen on and couldn't: said by every answer until a change
     * listens again */
    private problem: string | null = null;
    /* the problem is https's start's (a GameSlate's certificate that can't be read), which a
     * reset clears (PAIRING-35) */
    private problemIsHttps = false;
    /* one listener change at a time: a request is checked before it joins, so a slow or
     * refused one never holds up the PC's own */
    private changing: Promise<void> = Promise.resolve();

    constructor(private readonly opts: NetworkAccessOptions) {
        this.lan = opts.loopbackOnly !== true && (opts.fixed || opts.saved);
    }

    /** The one https name (PAIRING-05), or null before https first starts. */
    get httpsName(): string | null {
        return this.opts.https.httpsName;
    }

    /** What the routes need of https (tls/landing-routes.ts). */
    httpsFacts(hostname: string): HttpsFacts {
        return this.opts.https.facts(hostname);
    }

    /** Whether other devices may connect now. */
    get isOn(): boolean {
        return this.lan;
    }

    /** Listens as the switch says (NETWORK-01, 02), and answers mDNS only while on (NETWORK-07). */
    async start(): Promise<void> {
        if (this.lan) await this.startHttpsOrStayLocal();
        await this.opts.listeners.listenOn(listenAddresses(this.lan));
        if (this.lan) this.stopMdns = this.opts.startMdns();
    }

    /* A saved switch whose https can't start (a GameSlate's certificate that can't be read)
     * starts on this computer only and says why at every answer, so the PC's own page can
     * still be opened. A PC kept on by its service has no page of its own: its start fails. */
    private async startHttpsOrStayLocal(): Promise<void> {
        try {
            await this.opts.https.start();
        } catch (e) {
            if (this.opts.fixed) throw e;
            const why = e instanceof Error ? e.message : String(e);
            this.lan = false;
            this.problem = `GameSlate couldn't start https, so other devices can't connect: ${why}`;
            this.problemIsHttps = true;
            this.opts.log(`[gameslate] ${this.problem}`);
        }
    }

    /** The port listened on. Throws before the first listen. */
    get port(): number {
        return this.opts.listeners.listeningPort;
    }

    /** Stops mDNS, stops listening and ends every connection. */
    async close(): Promise<void> {
        this.opts.https.stop();
        this.stopMdns?.();
        this.stopMdns = null;
        await this.opts.listeners.close();
    }

    /** Whether a connection may be served: while off, only this computer's (a network one can
     * only arrive in the moment before the listener closes). */
    admits(socket: Socket): boolean {
        return this.lan || isLoopbackAddress(socket.remoteAddress);
    }

    /** The switch as the asking request sees it: `here` is whether it comes from this computer
     * (`isThisComputer`, NETWORK-10). */
    view(req: AskingRequest): NetworkAccessResponse {
        return this.viewAs(isThisComputer(req));
    }

    /** The switch as the PC's own page sees it: the start-up lines' (PAIRING-20). */
    viewForPc(): NetworkAccessResponse {
        return this.viewAs(true);
    }

    private viewAs(here: boolean): NetworkAccessResponse {
        const shape = {
            fixed: this.opts.fixed,
            pcOs: this.opts.pcOs(),
            windowsGames: this.opts.windowsGames?.() ?? false,
            here,
            problem: this.problem,
        };
        if (!this.lan) return { lan: false, link: null, ...shape };
        const secure = this.opts.secureLink();
        return {
            lan: true,
            link: this.opts.link(),
            addressLink: this.opts.addressLink(),
            secureLink: secure,
            authority: shape.here ? this.getAuthorityCheck() : null,
            checkProblem: this.opts.https.checkFailed ? checkProblemOf(secure) : null,
            ...shape,
        };
    }

    /* while other devices may connect, https has started, so GameSlate's certificate is read */
    private getAuthorityCheck(): AuthorityCheck {
        const check = this.opts.https.findAuthorityCheck();
        guard(check !== null, "other devices may connect, but GameSlate's certificate isn't read");
        return check;
    }

    /** `gameslate certificate reset` (PAIRING-35): new certificates, served at once, and the
     * landing link a device opens to install the new one while other devices may connect. */
    resetCertificate(): CertificateReset {
        const reset = this.opts.https.resetCertificate();
        /* the certificate https couldn't start with is replaced: the switch can be turned on */
        if (this.problemIsHttps) this.problem = null;
        this.problemIsHttps = false;
        return { ...reset, landing: this.lan ? this.opts.link() : null };
    }

    routes(): Route[] {
        return [
            {
                method: 'GET',
                path: '/api/network',
                /* the certificate's fingerprint only to the PC (PAIRING-20) */
                who: 'paired',
                handle: (req, res) =>
                    fromOwnPage(req)
                        ? reply(res, 200, this.view(req))
                        : reply(res, 403, { error: CROSS_ORIGIN }),
            },
            {
                method: 'POST',
                path: '/api/network',
                /* off from a paired device or the PC (PAIRING-82); on only from the PC, by its body
                 * (answerPost) */
                who: 'paired',
                handle: (req, res) => {
                    void this.answerPost(req, res).catch((e: unknown) => {
                        const why = e instanceof Error ? e.message : String(e);
                        this.opts.log(`[gameslate] the network switch failed: ${why}`);
                        if (!res.headersSent)
                            reply(res, 500, { error: `The switch failed: ${why}` });
                    });
                },
            },
            /* only the PC, through loopback (tls/certificate-reset.ts) */
            ...certificateResetRoutes(() => this.resetCertificate()),
        ];
    }

    private async answerPost(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
        if (!fromOwnPage(req)) return reply(res, 403, { error: CROSS_ORIGIN });
        const body = await readRequestBody(req, MAX_BODY_CHARS);
        if (body.kind === 'too-large') return reply(res, 413, { error: 'too large' });
        const parsed = parseBody(body.text);
        if (!parsed) return reply(res, 400, { error: 'invalid body' });
        if (parsed.lan && !isThisComputer(req))
            return reply(res, 403, {
                error: 'other devices can be let in only from GameSlate on the PC itself',
            });
        if (this.opts.loopbackOnly === true && parsed.lan)
            return reply(res, 409, { error: 'this developer build listens on this computer only' });
        if (this.opts.fixed)
            return reply(res, 409, {
                error: 'this PC keeps the network on: its service setting says so',
            });
        const change = this.changing.then(() => this.change(parsed.lan, req, res));
        this.changing = change.catch(() => undefined);
        await change;
    }

    private async change(
        lan: boolean,
        req: http.IncomingMessage,
        res: http.ServerResponse,
    ): Promise<void> {
        if (lan === this.lan) return reply(res, 200, this.view(req));
        if (lan) await this.turnOn(req, res);
        else await this.turnOff(req, res);
    }

    private async turnOn(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
        const refused = await this.enable();
        if (refused !== null)
            return reply(res, 500, {
                error: refused,
                ...(refused === NO_MAIN_TO_LET_IN ? { code: NO_PRIMARY_CODE } : {}),
            });
        reply(res, 200, this.view(req));
    }

    /** The PC's own act of letting other devices in without a page's request: the tray's
     * Connect a phone or tablet and `gameslate connect` (FIRSTRUN-04, 05). The caller has
     * judged who is asking (a call inside the daemon, or the loopback route's PC check); this
     * only refuses what the page's own press would be refused: a build that listens on this
     * computer only, a PC whose service keeps it on already. Null when it is on now, else the
     * PC's words. */
    async turnOnForPc(): Promise<string | null> {
        if (this.opts.loopbackOnly === true)
            return 'this developer build listens on this computer only';
        if (this.opts.fixed) return null;
        const change = this.changing.then(() => (this.lan ? null : this.enable()));
        this.changing = change.then(
            () => undefined,
            () => undefined,
        );
        return change;
    }

    private mayLetIn(): boolean {
        return this.opts.hasMain === undefined || this.opts.hasMain();
    }

    /* Turns it on, https first: the network is never let in over http alone (PAIRING-01). Null
     * when on, else why not, in words for the player. */
    private async enable(): Promise<string | null> {
        if (!this.mayLetIn()) return NO_MAIN_TO_LET_IN;
        try {
            await this.opts.https.start();
        } catch (e) {
            /* Recovered: a certificate that cannot be made is logged and answered with 500, so
             * the network is not let in over http */
            const why = e instanceof Error ? e.message : String(e);
            this.opts.log(`[gameslate] couldn't make the https certificate: ${why}`);
            return `GameSlate couldn't make its https certificate: ${why}`;
        }
        /* again, just before listening: https took time, and a Factory reset may have come in it */
        if (!this.mayLetIn()) {
            this.opts.https.stop();
            return NO_MAIN_TO_LET_IN;
        }
        this.opts.save(true);
        try {
            await this.opts.listeners.listenOn(listenAddresses(true));
            this.problem = null;
            this.problemIsHttps = false;
        } catch (e) {
            /* Reported: the network address couldn't be listened on (another program holds the port
             * there): back to this computer only, listening first, and said */
            const why = e instanceof Error ? e.message : String(e);
            this.opts.https.stop();
            await this.listenOrSay(false);
            this.opts.save(false);
            this.opts.log(`[gameslate] couldn't listen on the network: ${why}`);
            return `GameSlate couldn't listen on the network: ${why}`;
        }
        this.lan = true;
        this.stopMdns = this.opts.startMdns();
        this.opts.log('[gameslate] other devices on this network may connect now');
        return null;
    }

    /* Off first, saved after: a settings folder that can't be written never keeps the network
     * open. The answer goes before the network's connections close, the one that asked
     * included. */
    private async turnOff(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
        this.lan = false;
        this.stopMdns?.();
        this.stopMdns = null;
        this.opts.https.stop();
        let saveFailed: string | null = null;
        try {
            this.opts.save(false);
        } catch (e) {
            /* Recovered: a failed save is logged and kept as saveFailed, which the reply
             * reports; the switch is off regardless */
            saveFailed = e instanceof Error ? e.message : String(e);
            this.opts.log(`[gameslate] the network switch is off, but not saved: ${saveFailed}`);
        }
        if (saveFailed === null) reply(res, 200, this.view(req));
        else
            reply(res, 500, {
                error: `Other devices are shut out, but the switch couldn't be saved, so it will be on again at GameSlate's next start: ${saveFailed}`,
            });
        /* settles at once for an answer whose connection already closed */
        await finished(res).catch(() => undefined);
        this.opts.listeners.closeOutsideLoopback();
        await this.listenOrSay(false);
        if (this.problem === null)
            this.opts.log('[gameslate] GameSlate answers only this computer now');
    }

    /* listens as `lan` says; a failure is kept and said by every answer (Settings shows it),
     * never left as a healthy-looking switch */
    private async listenOrSay(lan: boolean): Promise<void> {
        try {
            await this.opts.listeners.listenOn(listenAddresses(lan));
            this.problem = null;
            this.problemIsHttps = false;
        } catch (e) {
            /* Recovered: a failed listen is kept as this.problem, shown to the player, rather
             * than pretending the switch took */
            const why = e instanceof Error ? e.message : String(e);
            this.problemIsHttps = false;
            this.problem = `GameSlate couldn't listen on ${lan ? 'the network' : 'this computer'}: ${why}. Restart GameSlate.`;
            this.opts.log(`[gameslate] ${this.problem}`);
        }
    }
}

function parseBody(text: string): NetworkAccessBody | null {
    try {
        const checked = NetworkAccessBodySchema.safeParse(JSON.parse(text || '{}'));
        return checked.success ? checked.data : null;
    } catch {
        /* Recovered: an unparseable body is not a valid request, so null and the caller refuses
         * it */
        return null;
    }
}

function reply(res: http.ServerResponse, status: number, body: unknown): void {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
}
