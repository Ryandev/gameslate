import type http from 'node:http';
import { z } from 'zod';
import { FileLineKeysSchema, MAX_FILE_GRANTS, PluginIdSchema, Sha256Schema } from '@mabelguide/sdk';
import { CROSS_ORIGIN, fromOwnPage } from '../network/access.js';
import { readRequestBody } from '../config/boundaries.js';
import type { Route } from '../http/routes.js';
import { FirstStartInstall, type RetryClock } from './first-start.js';
import type { PluginListChecker } from '../plugin-list/list-checker.js';
import type { PluginInstaller } from './installer.js';
import { tryAgainRoute } from './try-again-route.js';

/*
 * The cog's routes for plugins added by URL, all POST from Mabel's own page (access.ts):
 *   /api/plugins/preview      { url }           → { preview }: what the URL holds, nothing installed
 *   /api/plugins/install      { url, sha256 }   install it, if its zip is still the one previewed
 *   /api/plugins/install-known { pluginId, sha256, fileKeys? }  a known plugin, or its newer pin (the index)
 *   /api/plugins/update       { pluginId, sha256, fileKeys? }  install the pending update the player saw
 *   /api/plugins/remove       { pluginId }      delete an installed plugin
 *   /api/plugins/hide         { pluginId, hidden }  hide or show a preset
 *   /api/plugins/auto-update  { pluginId, on }
 *   /api/plugins/check        {}                re-read every manifest URL (the cog opened)
 *   /api/plugins/try-again    { pluginId }      the PC only: try a chosen plugin again
 *                                               (try-again-route.ts)
 */

const MAX_BODY_CHARS = 4000;
/* the two yes routes carry the keys of the file lines listed, up to MAX_FILE_GRANTS of them */
const MAX_YES_BODY_CHARS = 400 * MAX_FILE_GRANTS + MAX_BODY_CHARS;
const YES_ROUTES = new Set(['/api/plugins/install-known', '/api/plugins/update']);

const Url = z.string().min(1).max(2000);
const Id = z.object({ pluginId: PluginIdSchema });

type Action = (installer: PluginInstaller, body: unknown) => Promise<unknown>;

const ACTIONS: Record<string, Action> = {
    '/api/plugins/preview': async (i, body) =>
        i.previewAddress(z.object({ url: Url }).parse(body).url),
    '/api/plugins/install': async (i, body) => {
        const r = z.object({ url: Url, sha256: Sha256Schema }).parse(body);
        await i.install(r.url, r.sha256);
        return { ok: true };
    },
    '/api/plugins/install-known': async (i, body) => {
        const r = Id.extend({ sha256: Sha256Schema, fileKeys: FileLineKeysSchema }).parse(body);
        await i.installKnown(r.pluginId, r.sha256, r.fileKeys);
        return { ok: true };
    },
    '/api/plugins/update': async (i, body) => {
        const r = Id.extend({ sha256: Sha256Schema, fileKeys: FileLineKeysSchema }).parse(body);
        await i.update(r.pluginId, r.sha256, r.fileKeys);
        return { ok: true };
    },
    '/api/plugins/remove': async (i, body) => {
        await i.remove(Id.parse(body).pluginId);
        return { ok: true };
    },
    '/api/plugins/hide': async (i, body) => {
        const r = Id.extend({ hidden: z.boolean() }).parse(body);
        await i.setHidden(r.pluginId, r.hidden);
        return { ok: true };
    },
    '/api/plugins/auto-update': async (i, body) => {
        const r = Id.extend({ on: z.boolean() }).parse(body);
        await i.setAutoUpdate(r.pluginId, r.on);
        return { ok: true };
    },
};

export class InstallRoutes {
    constructor(
        private readonly installer: PluginInstaller,
        /** the installer's choice (PLUGINS-05): with it the daemon installs it at its start and
         * answers "Try again" (PLUGINS-66); without it, neither */
        wantedFile?: string,
        clock?: RetryClock,
    ) {
        this.firstStart =
            wantedFile === undefined ? null : new FirstStartInstall(installer, wantedFile, clock);
    }

    readonly firstStart: FirstStartInstall | null;

    /** Asked when the cog opens and after the start's choice is read (PLUGINS-21); none asks
     * nothing. Set once by whatever wires the checker, which needs the installer first. */
    listChecker: Pick<PluginListChecker, 'check'> | null = null;

    /** Reads the choice and installs it in the background; the start never waits for it or fails
     * on it (PLUGINS-64). */
    startFirstStart(): void {
        /* the list is asked for once the choice is known, since a wanted install lets it be asked */
        const afterChoice = () => this.askList('start');
        if (this.firstStart === null) return afterChoice();
        /* the install reports each failure at its plugin and never rejects (first-start.ts) */
        void this.firstStart.start(afterChoice);
    }

    /* the check decides by PLUGINS-21 whether this moment asks; a failure is logged, never the
     * moment's own failure */
    private askList(moment: 'start' | 'settings-opened'): void {
        this.listChecker?.check(moment).catch((e: unknown) => {
            /* Reported: logged on the PC; the next moment asks again */
            console.error(
                `[plugins] the plugin list: ${e instanceof Error ? e.message : String(e)}`,
            );
        });
    }

    /** The daemon is stopping: no timer is left and no further plugin is tried. */
    stop(): void {
        this.firstStart?.stop();
    }

    /** The daily check, as the timer runs it (`dailyPluginCheck`): set once by whatever wires the
     * timers. Opening Settings asks only when a check is due and the switch is on, and records it. */
    checkIfDue: (() => Promise<void>) | null = null;

    private async checkSoon(): Promise<unknown> {
        this.askList('settings-opened');
        await this.checkIfDue?.();
        return { ok: true };
    }

    /** The routes above. */
    routes(): Route[] {
        const actions: Array<[string, Action]> = [
            ...Object.entries(ACTIONS),
            ['/api/plugins/check', () => this.checkSoon()],
        ];
        const own: Route[] = actions.map(([pathname, action]) => ({
            method: 'POST',
            path: pathname,
            who: 'paired',
            handle: (req, res) =>
                this.answer(
                    req,
                    res,
                    action,
                    YES_ROUTES.has(pathname) ? MAX_YES_BODY_CHARS : MAX_BODY_CHARS,
                ),
        }));
        return this.firstStart === null ? own : [...own, tryAgainRoute(this.firstStart)];
    }

    private answer(
        req: http.IncomingMessage,
        res: http.ServerResponse,
        action: Action,
        maxChars: number,
    ): void {
        const reply = (status: number, body: unknown) => {
            res.writeHead(status, {
                'Content-Type': 'application/json',
                'Cache-Control': 'no-store',
            });
            res.end(JSON.stringify(body));
        };
        if (!fromOwnPage(req)) {
            reply(403, { error: CROSS_ORIGIN });
            return;
        }
        void readRequestBody(req, maxChars)
            .then(async body => {
                if (body.kind === 'too-large') return reply(413, { error: 'too large' });
                let parsed: unknown;
                try {
                    parsed = body.text ? JSON.parse(body.text) : {};
                } catch {
                    /* Recovered: a body that is not JSON is answered with 400 */
                    return reply(400, { error: 'the body is not JSON' });
                }
                try {
                    reply(200, await action(this.installer, parsed));
                } catch (e) {
                    /* Recovered: an install action that fails is answered with its message (400
                     * for bad input, 409 otherwise) */
                    reply(e instanceof z.ZodError ? 400 : 409, {
                        error: e instanceof Error ? e.message : String(e),
                    });
                }
            })
            .catch((e: unknown) =>
                reply(400, { error: e instanceof Error ? e.message : String(e) }),
            );
    }
}
