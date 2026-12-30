/*
 * "Connect a phone or tablet" asked at the PC itself (docs/specs/first-run.md, FIRSTRUN-04, 05):
 * the tray's choice (a call inside the daemon, as Factory reset) and `gameslate connect` (the
 * loopback route). Two things come of it: the network is turned on, but only when GameSlate has a
 * primary device already, and the PC's own page is told, once and for a minute, to show the card. The
 * address alone asks for nothing: no query, fragment or link reaches either.
 */

import type http from 'node:http';
import type { PairingView } from '@gameslate/sdk';
import { monotonicMs } from '@gameslate/sources';
import { abortedBody, readRequestBody } from '../config/boundaries.js';
import { CROSS_ORIGIN, fromOwnPage, isThisComputer } from '../network/access.js';
import type { Route } from '../http/routes.js';

/** The PC's page asks it on opening, and `gameslate connect` asks the second (FIRSTRUN-04, 05). */
export const CONNECT_CARD_PATH = '/api/connect-card';
export const CONNECT_PATH = '/api/connect';

const MAX_BODY_CHARS = 200;

/** How long the PC's page may still be told that the card was asked for. */
export const CARD_ASKED_FOR_MS = 60_000;

/** What the PC's own act came to: whether other devices may connect now, and why not when it
 * tried, in words for the player. */
export interface ConnectOutcome {
    network: 'on' | 'left-off';
    problem: string | null;
}

export interface ConnectDeps {
    /** who the primary device is (PAIRING-59) */
    main: () => 'none' | 'pc' | 'device';
    /** whether other devices may connect now */
    isOn: () => boolean;
    /** turns the network on as the PC's own act: null when on, else why not */
    turnOn: () => Promise<string | null>;
    now: () => number;
    log: (line: string) => void;
}

/* The words for a PC with no primary device: it opens the page, which claims, and the page's button
 * does the rest (FIRSTRUN-04). */
export const NO_MAIN_YET =
    'GameSlate has no primary device yet: its page on this computer claims that first, and its Connect a phone or tablet button does the rest.';

export class ConnectPhone {
    private askedAt: number | null = null;
    /* why the network was not turned on when the PC asked (the tray has no room to say it) */
    private askedProblem: string | null = null;

    constructor(private readonly deps: ConnectDeps) {}

    /** The PC asked for the card. With a primary device the network turns on first; with none it is
     * left off, so no other device can load GameSlate first and become the primary one. Either way
     * the PC's page is told once to show the card. */
    async fromPc(): Promise<ConnectOutcome> {
        const outcome = await this.turnOnWhenMain();
        this.askedAt = this.deps.now();
        this.askedProblem = outcome.problem;
        return outcome;
    }

    private async turnOnWhenMain(): Promise<ConnectOutcome> {
        if (this.deps.main() === 'none') {
            this.deps.log(`[gameslate] connect a phone: ${NO_MAIN_YET}`);
            /* nothing is turned on, but where it is on already that is said as it is */
            return { network: this.deps.isOn() ? 'on' : 'left-off', problem: null };
        }
        try {
            const problem = await this.deps.turnOn();
            return { network: problem === null ? 'on' : 'left-off', problem };
        } catch (e) {
            /* Recovered: a switch that could not be written is said to the player, and the page
             * still shows the card with the switch as it stands */
            const why = e instanceof Error ? e.message : String(e);
            this.deps.log(`[gameslate] connect a phone: ${why}`);
            return { network: 'left-off', problem: why };
        }
    }

    /** Whether the page on this computer is to show the card now: true once, within a minute of
     * the PC's ask, and never again for that ask. Its caller has judged that the page is the
     * PC's own. */
    take(): boolean {
        return this.told().asked;
    }

    /** `take`, and with it the reason the network was not turned on when the PC asked, so the
     * page says it where the tray could not. Cleared with the ask. */
    told(): { asked: boolean; problem: string | null } {
        const at = this.askedAt;
        const problem = this.askedProblem;
        this.askedAt = null;
        this.askedProblem = null;
        const asked = at !== null && this.deps.now() - at <= CARD_ASKED_FOR_MS;
        return { asked, problem: asked ? problem : null };
    }
}

const send = (res: http.ServerResponse, status: number, body: unknown): void => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
};

/** The two routes (FIRSTRUN-04, 05), both POSTs the PC alone may make: no address asks for the
 * card, and the first clears the ask once it is told. `onlyPc` is the refusal for any other
 * asker, in the PC's words. */
export function connectRoutes(connect: ConnectPhone, onlyPc: string): Route[] {
    const pcOnly =
        (run: (res: http.ServerResponse) => void): Route['handle'] =>
        (req, res) => {
            if (!fromOwnPage(req)) return send(res, 403, { error: CROSS_ORIGIN });
            if (!isThisComputer(req)) return send(res, 403, { error: onlyPc });
            readRequestBody(req, MAX_BODY_CHARS).then(
                body =>
                    body.kind === 'too-large' ? send(res, 413, { error: 'too large' }) : run(res),
                abortedBody(res),
            );
        };
    return [
        {
            method: 'POST',
            path: CONNECT_CARD_PATH,
            who: 'pc',
            handle: pcOnly(res => send(res, 200, connect.told())),
        },
        {
            method: 'POST',
            path: CONNECT_PATH,
            who: 'pc',
            handle: pcOnly(res => {
                connect.fromPc().then(
                    outcome => send(res, 200, outcome),
                    () => send(res, 500, { error: 'GameSlate could not do this.' }),
                );
            }),
        },
    ];
}

/** The daemon's: who the primary device is from its pairing, the switch from its network. */
export function daemonConnect(
    pairing: { viewFor: (asker: { kind: 'pc' }) => PairingView },
    network: () => { turnOnForPc: () => Promise<string | null>; isOn: boolean },
): ConnectPhone {
    return new ConnectPhone({
        main: () => {
            const view = pairing.viewFor({ kind: 'pc' });
            return view.asker === 'pc' ? view.main : 'none';
        },
        isOn: () => network().isOn,
        turnOn: () => network().turnOnForPc(),
        now: monotonicMs,
        log: line => console.warn(line),
    });
}
