import type http from 'node:http';
import { finished } from 'node:stream/promises';
import {
    NetworkAccessBodySchema,
    type NetworkAccessBody,
    type NetworkAccessResponse,
} from '@gameslate/sdk';
import { CROSS_ORIGIN, fromOwnPage } from './access.js';
import { readRequestBody } from './boundaries.js';
import { saveLanAccess } from './daemon-config.js';
import { isLoopbackAddress, Listeners, listenAddresses } from './listeners.js';
import { getPrimaryLanIp, startMdnsResponder, type ScreenUrls } from './mdns.js';
import type { Route } from './routes.js';
import type { DaemonOptions } from './server.js';

/*
 * Settings → Share with another device's "Let other devices on this network connect"
 * (docs/specs/network-access.md; the maintainer, 2026-12-18). Off, the default on every system,
 * GameSlate listens on loopback only. On, it listens on the network and answers mDNS.
 *
 *   GET  /api/network            the switch, and the link a phone opens while it's on
 *   POST /api/network  { lan }   on only from a connection whose socket is this computer's own
 *                                (never judged by a header); off from any device
 *
 * Both from GameSlate's own page only (`fromOwnPage`), to this machine's names (`allowsHost`).
 */

/** The service's setting that keeps the switch on: a PC whose only screens are other devices
 * (the gaming PC, `deploy/gameslate.service`). */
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

/** The one link a phone opens: by the LAN IP when there is one, else by the mDNS name. */
export function phoneLink(urls: ScreenUrls): string {
    return urls.lanUrl ?? urls.mdnsUrl;
}

/** The daemon's switch: its listeners on `opts.port`, each server given `serve`, saved in
 * `opts.configDir`, answering mDNS for `mdnsFqdn` while on. */
export function daemonNetwork(
    opts: Pick<DaemonOptions, 'port' | 'configDir' | 'network' | 'startMdns'>,
    daemon: { serve: (server: http.Server) => void; mdnsFqdn: string; link: () => string },
): NetworkAccess {
    const startMdns = opts.startMdns ?? startMdnsResponder;
    const log = (line: string) => console.warn(line);
    return new NetworkAccess({
        saved: opts.network.saved,
        fixed: opts.network.fixed,
        listeners: new Listeners(daemon.serve, opts.port, log),
        save: lan => saveLanAccess(opts.configDir, lan),
        startMdns: () => startMdns(daemon.mdnsFqdn, getPrimaryLanIp),
        link: daemon.link,
        platform: process.platform,
        log,
    });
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
    listeners: SwitchListeners;
    /** saves the switch; throws when it can't (`saveLanAccess`) */
    save: (lan: boolean) => void;
    /** starts the mDNS responder; returns its stop */
    startMdns: () => () => void;
    /** the address a phone opens (the PC's network address, else its .local name) */
    link: () => string;
    platform: NodeJS.Platform;
    log: (line: string) => void;
}

type Socket = { remoteAddress?: string | undefined };

export class NetworkAccess {
    private lan: boolean;
    private stopMdns: (() => void) | null = null;
    /* an address GameSlate should listen on and couldn't: said by every answer until a change
     * listens again */
    private problem: string | null = null;
    /* one listener change at a time: a request is checked before it joins, so a slow or
     * refused one never holds up the PC's own */
    private changing: Promise<void> = Promise.resolve();

    constructor(private readonly opts: NetworkAccessOptions) {
        this.lan = opts.fixed || opts.saved;
    }

    /** Whether other devices may connect now. */
    get isOn(): boolean {
        return this.lan;
    }

    /** Listens as the switch says (NETWORK-01, 02), and answers mDNS only while on (NETWORK-07). */
    async start(): Promise<void> {
        await this.opts.listeners.listenOn(listenAddresses(this.lan));
        if (this.lan) this.stopMdns = this.opts.startMdns();
    }

    /** The port listened on. Throws before the first listen. */
    get port(): number {
        return this.opts.listeners.listeningPort;
    }

    /** Stops mDNS, stops listening and ends every connection. */
    async close(): Promise<void> {
        this.stopMdns?.();
        this.stopMdns = null;
        await this.opts.listeners.close();
    }

    /** Whether a connection may be served: while off, only this computer's (a network one can
     * only arrive in the moment before the listener closes). */
    admits(socket: Socket): boolean {
        return this.lan || isLoopbackAddress(socket.remoteAddress);
    }

    /** The switch as the asking connection sees it: `here` is whether it is this computer's,
     * by its socket (NETWORK-10). */
    view(socket: Socket): NetworkAccessResponse {
        const shape = {
            fixed: this.opts.fixed,
            pcOs: this.opts.platform === 'win32' ? ('windows' as const) : ('other' as const),
            here: isLoopbackAddress(socket.remoteAddress),
            problem: this.problem,
        };
        return this.lan
            ? { lan: true, link: this.opts.link(), ...shape }
            : { lan: false, link: null, ...shape };
    }

    routes(): Route[] {
        return [
            {
                method: 'GET',
                path: '/api/network',
                handle: (req, res) =>
                    fromOwnPage(req)
                        ? reply(res, 200, this.view(req.socket))
                        : reply(res, 403, { error: CROSS_ORIGIN }),
            },
            {
                method: 'POST',
                path: '/api/network',
                handle: (req, res) => {
                    void this.answerPost(req, res).catch((e: unknown) => {
                        const why = e instanceof Error ? e.message : String(e);
                        this.opts.log(`[gameslate] the network switch failed: ${why}`);
                        if (!res.headersSent)
                            reply(res, 500, { error: `The switch failed: ${why}` });
                    });
                },
            },
        ];
    }

    private async answerPost(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
        if (!fromOwnPage(req)) return reply(res, 403, { error: CROSS_ORIGIN });
        const body = await readRequestBody(req, MAX_BODY_CHARS);
        if (body.kind === 'too-large') return reply(res, 413, { error: 'too large' });
        const parsed = parseBody(body.text);
        if (!parsed) return reply(res, 400, { error: 'invalid body' });
        /* by the socket the request came on, never a header: a proxy's X-Forwarded-For or a
         * Host of "localhost" says nothing of where the request came from */
        if (parsed.lan && !isLoopbackAddress(req.socket.remoteAddress))
            return reply(res, 403, {
                error: 'other devices can be let in only from GameSlate on the PC itself',
            });
        if (this.opts.fixed)
            return reply(res, 409, {
                error: 'this PC keeps the network on: it has no screen of its own',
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
        if (lan === this.lan) return reply(res, 200, this.view(req.socket));
        if (lan) await this.turnOn(req, res);
        else await this.turnOff(req, res);
    }

    private async turnOn(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
        this.opts.save(true);
        try {
            await this.opts.listeners.listenOn(listenAddresses(true));
            this.problem = null;
        } catch (e) {
            /* the network address couldn't be listened on (another program holds the port
             * there): back to this computer only, listening first, and said */
            const why = e instanceof Error ? e.message : String(e);
            await this.listenOrSay(false);
            this.opts.save(false);
            this.opts.log(`[gameslate] couldn't listen on the network: ${why}`);
            return reply(res, 500, { error: `GameSlate couldn't listen on the network: ${why}` });
        }
        this.lan = true;
        this.stopMdns = this.opts.startMdns();
        this.opts.log('[gameslate] other devices on this network may connect now');
        reply(res, 200, this.view(req.socket));
    }

    /* Off first, saved after: a settings folder that can't be written never keeps the network
     * open. The answer goes before the network's connections close, the one that asked
     * included. */
    private async turnOff(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
        this.lan = false;
        this.stopMdns?.();
        this.stopMdns = null;
        let saveFailed: string | null = null;
        try {
            this.opts.save(false);
        } catch (e) {
            saveFailed = e instanceof Error ? e.message : String(e);
            this.opts.log(`[gameslate] the network switch is off, but not saved: ${saveFailed}`);
        }
        if (saveFailed === null) reply(res, 200, this.view(req.socket));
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
        } catch (e) {
            const why = e instanceof Error ? e.message : String(e);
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
        return null;
    }
}

function reply(res: http.ServerResponse, status: number, body: unknown): void {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
}
