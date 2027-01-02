import type http from 'node:http';
import type { z } from 'zod';
import {
    EmptyBodySchema,
    UpdateAcceptBodySchema,
    UpdateSwitchBodySchema,
    type PluginUpdatesPart,
    type UpdatesResponse,
} from '@mabelguide/sdk';
import { CROSS_ORIGIN, fromOwnPage } from '../network/access.js';
import { readRequestBody } from '../config/boundaries.js';
import type { Route } from '../http/routes.js';
import type { SettingsUpdater } from './settings-updater.js';

/*
 * Settings → Updates (docs/specs/updates.md, UPDATES-18), from Mabel's own page only (the
 * request handler checks the Host first, `allowsHost`):
 *   GET  /api/updates                              what the updater shows
 *   POST /api/updates/switch   { on }              the one Updates switch: saves Mabel's and the plugins' answer
 *   POST /api/updates/check    {}                  Check now: Mabel and the plugins, once each
 *   POST /api/updates/install  {}                  Install now
 *   POST /api/updates/accept   { manifestSha256 }  yes to what that release's plugins ask for
 * None takes a URL, a path, a version or text. An install that can't update itself (start-updates.ts) has
 * no updater: the GET says so, install and accept are refused, and the switch and Check now reach the
 * plugins alone.
 */

const MAX_BODY_CHARS = 200;

/** The plugins' side of the one switch and the one Check now (PLUGINS-100). */
export interface PluginUpdates {
    /** the switch the plugins follow: saved, else the updater's saved answer, else on */
    on: () => boolean;
    /** saves the answer, on as well as off */
    setOn: (on: boolean) => void;
    /** asks once, whatever the switch says */
    checkNow: () => Promise<void>;
    /** when the last check ended and succeeded, and how it failed */
    record: () => Omit<PluginUpdatesPart, 'on'>;
}

/** what a route's action may touch: either part can be missing */
type Parts = { updater: SettingsUpdater | null; plugins: PluginUpdates | null };

type Action<T> = {
    schema: z.ZodType<T, z.ZodTypeDef, unknown>;
    /** an action on Mabel's own updater only: refused where there is none */
    needsUpdater: boolean;
    /** what the page is told when the action couldn't start: a full disk, say */
    failed: string;
    run: (parts: Parts, body: T) => void | Promise<void>;
};

export class UpdateRoutes {
    /** set by whatever wires the plugins' timers, which needs the installer first */
    plugins: PluginUpdates | null = null;

    constructor(private readonly updater: SettingsUpdater | null) {}

    /** Mabel's own switch, for the plugins' to go by (install/update-switch.ts); null where there is none: no
     * updater, or no key. A record that can't be read turns nothing on, so it counts as off. */
    updaterOn(): boolean | null {
        const view = this.updater?.view();
        if (view === undefined || view.status.kind === 'no-key') return null;
        return view.status.kind === 'state-unreadable' ? false : view.on;
    }

    /** What GET /api/updates answers. */
    view(): UpdatesResponse {
        const plugins = this.pluginsPart();
        return this.updater ? { ...this.updater.view(), plugins } : { updater: false, plugins };
    }

    /** The plugins' part; `on` is null when the PC's settings file can't be read: unknown, not "on". */
    private pluginsPart(): PluginUpdatesPart {
        if (!this.plugins)
            return { on: true, lastCheckAt: null, lastSuccessAt: null, failure: null };
        const record = this.plugins.record();
        try {
            return { on: this.plugins.on(), ...record };
        } catch (e) {
            /* Reported: the page says the switch is unknown, and the PC's log names the file */
            console.error("[updates] the plugins' update switch can't be read:", e);
            return { on: null, ...record };
        }
    }

    routes(): Route[] {
        const post = <T>(path: string, action: Action<T>): Route => ({
            method: 'POST',
            path,
            who: 'paired',
            handle: (req, res) => this.answer(req, res, action),
        });
        return [
            {
                method: 'GET',
                path: '/api/updates',
                who: 'paired',
                handle: (req, res) => this.answer(req, res, null),
            },
            post('/api/updates/switch', {
                schema: UpdateSwitchBodySchema,
                needsUpdater: false,
                failed: "the switch couldn't be saved",
                run: ({ updater, plugins }, b) => {
                    /* both answers are saved each time, on as well as off, so nothing decides the
                     * other by what it found saved or by default. Mabel's goes first: it can fail
                     * after side effects (off removes a staged build), the plugins' is one write,
                     * and a refusal of either leaves the two answers as they were */
                    const mabel = updater && !updater.refusedWhy() ? updater : null;
                    const before = mabel?.view().on;
                    mabel?.setOn(b.on);
                    try {
                        plugins?.setOn(b.on);
                    } catch (e) {
                        /* Reported: rethrown after Mabel's own answer is put back, so the 500 says the
                         * switch was not saved and the two agree */
                        if (mabel && before !== undefined) mabel.setOn(before);
                        throw e;
                    }
                },
            }),
            post('/api/updates/check', {
                schema: EmptyBodySchema,
                needsUpdater: false,
                failed: "the check couldn't start",
                run: ({ updater, plugins }) => {
                    const asked: Array<Promise<void>> = [];
                    if (plugins) asked.push(plugins.checkNow());
                    if (updater && !updater.refusedWhy()) asked.push(updater.checkNow());
                    return Promise.all(asked).then(() => undefined);
                },
            }),
            post('/api/updates/install', {
                schema: EmptyBodySchema,
                needsUpdater: true,
                failed: "the install couldn't be asked for",
                run: ({ updater }) => updater?.installNow(),
            }),
            post('/api/updates/accept', {
                schema: UpdateAcceptBodySchema,
                needsUpdater: true,
                failed: "the yes couldn't be taken",
                run: ({ updater }, b) => updater?.accept(b.manifestSha256),
            }),
        ];
    }

    private answer<T>(
        req: http.IncomingMessage,
        res: http.ServerResponse,
        action: Action<T> | null,
    ): void {
        const reply = (status: number, body: unknown) => {
            res.writeHead(status, {
                'Content-Type': 'application/json',
                'Cache-Control': 'no-store',
            });
            res.end(JSON.stringify(body));
        };
        if (!fromOwnPage(req)) return reply(403, { error: CROSS_ORIGIN });
        if (!action) return reply(200, this.view());
        const updater = this.updater;
        const plugins = this.plugins;
        if (action.needsUpdater || !plugins) {
            if (!updater) return reply(404, { error: 'no updater in this build' });
            /* the updater's own words ("this build has no update key"), never a download's text */
            const why = updater.refusedWhy();
            if (why) return reply(409, { error: `updates are off: ${why}` });
        }
        void readRequestBody(req, MAX_BODY_CHARS).then(
            body => {
                if (body.kind === 'too-large') return reply(413, { error: 'too large' });
                let parsed: unknown;
                try {
                    parsed = JSON.parse(body.text || '{}');
                } catch {
                    /* Recovered: a body that is not JSON is answered with 400 */
                    return reply(400, { error: 'the body is not JSON' });
                }
                const checked = action.schema.safeParse(parsed);
                if (!checked.success) return reply(400, { error: 'invalid body' });
                /* a check runs on after the answer, which says "checking"; how it ended is the
                 * next GET's status */
                let started: void | Promise<void>;
                try {
                    started = action.run({ updater, plugins }, checked.data);
                } catch (e) {
                    /* Reported: the switch's record, the staged build it removes, or Linux' request
                     * (LINUXINSTALL-66) couldn't be written: said in the window */
                    console.error('[updates]', e);
                    return reply(500, { error: action.failed });
                }
                if (started) started.catch((e: unknown) => console.error('[updates]', e));
                reply(200, this.view());
            },
            () => reply(400, { error: 'the body could not be read' }),
        );
    }
}
