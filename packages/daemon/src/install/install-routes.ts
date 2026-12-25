import type http from 'node:http';
import { z } from 'zod';
import { PluginIdSchema, Sha256Schema } from '@gameslate/sdk';
import { CROSS_ORIGIN, fromOwnPage } from '../network/access.js';
import { readRequestBody } from '../config/boundaries.js';
import type { Route } from '../http/routes.js';
import type { PluginInstaller } from './installer.js';
import type { InstallOffers } from './offers.js';
import { monotonicMs } from '@gameslate/sources';

/*
 * The cog's routes for plugins added by URL, all POST from GameSlate's own page (access.ts):
 *   /api/plugins/preview      { url }           → { preview }: what the URL holds, nothing installed
 *   /api/plugins/install      { url, sha256 }   install it, if its zip is still the one previewed
 *   /api/plugins/install-known { pluginId, sha256, wants }  a known plugin, or its newer pin (the index)
 *   /api/plugins/update       { pluginId, sha256, wants }  install the pending update the player saw
 *   /api/plugins/rollback     { pluginId }      back to the version kept
 *   /api/plugins/remove       { pluginId }      delete an installed plugin
 *   /api/plugins/hide         { pluginId, hidden }  hide or show a preset
 *   /api/plugins/auto-update  { pluginId, on }
 *   /api/plugins/check        {}                re-read every manifest URL (the cog opened)
 *   GET /api/plugins/offer                      → { offer }: a known plugin a running game needs
 *   /api/plugins/offer/not-now { pluginId, gameId }  silence that offer until Settings → Plugins opens
 *   /api/plugins/offer/plugins-opened {}      Settings → Plugins opened: every Not now ends
 */

const MAX_BODY_CHARS = 4000;
/* the cog opening again within this doesn't fetch again */
const CHECK_THROTTLE_MS = 60_000;

const Url = z.string().min(1).max(2000);
const Id = z.object({ pluginId: PluginIdSchema });
/* the keys of the permissions and file lines the card showed (SETTINGS-122) */
const Shown = z.array(z.string().max(500)).max(500);

type Action = (installer: PluginInstaller, body: unknown) => Promise<unknown>;

const ACTIONS: Record<string, Action> = {
    '/api/plugins/preview': async (i, body) => ({
        preview: await i.preview(z.object({ url: Url }).parse(body).url),
    }),
    '/api/plugins/install': async (i, body) => {
        const r = z.object({ url: Url, sha256: Sha256Schema }).parse(body);
        await i.install(r.url, r.sha256);
        return { ok: true };
    },
    '/api/plugins/install-known': async (i, body) => {
        const r = Id.extend({ sha256: Sha256Schema, wants: Shown }).parse(body);
        await i.installKnown(r.pluginId, r.sha256, r.wants);
        return { ok: true };
    },
    '/api/plugins/update': async (i, body) => {
        const r = Id.extend({ sha256: Sha256Schema, wants: Shown }).parse(body);
        await i.update(r.pluginId, r.sha256, r.wants);
        return { ok: true };
    },
    '/api/plugins/rollback': async (i, body) => {
        await i.rollback(Id.parse(body).pluginId);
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
    private lastCheckAt = -Infinity;

    constructor(
        private readonly installer: PluginInstaller,
        private readonly now: () => number = monotonicMs,
        private readonly offers?: InstallOffers,
    ) {}

    /** Re-reads the manifest URLs unless that was done within the last minute. */
    private async checkSoon(): Promise<unknown> {
        if (this.now() - this.lastCheckAt >= CHECK_THROTTLE_MS) {
            this.lastCheckAt = this.now();
            await this.installer.checkForUpdates();
        }
        return { ok: true };
    }

    /** The routes above. */
    routes(): Route[] {
        const actions: Array<[string, Action]> = [
            ...Object.entries(ACTIONS),
            ['/api/plugins/check', () => this.checkSoon()],
        ];
        const posts: Route[] = actions.map(([pathname, action]) => ({
            method: 'POST',
            path: pathname,
            who: 'paired',
            handle: (req, res) => this.answer(req, res, action),
        }));
        return this.offers ? [...posts, ...this.offerRoutes(this.offers)] : posts;
    }

    /* SETTINGS-101, 124: read and silenced only by a screen that may change plugins */
    private offerRoutes(offers: InstallOffers): Route[] {
        const notNow = z.object({ pluginId: PluginIdSchema, gameId: z.string().min(1).max(200) });
        return [
            {
                method: 'GET',
                path: '/api/plugins/offer',
                who: 'paired',
                handle: (_req, res) => {
                    res.writeHead(200, {
                        'Content-Type': 'application/json',
                        'Cache-Control': 'no-store',
                    });
                    res.end(JSON.stringify({ offer: offers.current() }));
                },
            },
            {
                method: 'POST',
                path: '/api/plugins/offer/not-now',
                who: 'paired',
                handle: (req, res) =>
                    this.answer(req, res, (_installer, body) => {
                        const r = notNow.parse(body);
                        offers.notNow(r.pluginId, r.gameId);
                        return Promise.resolve({ ok: true });
                    }),
            },
            {
                /* the Plugins section of Settings opened, not the page that loaded (SETTINGS-101) */
                method: 'POST',
                path: '/api/plugins/offer/plugins-opened',
                who: 'paired',
                handle: (req, res) =>
                    this.answer(req, res, () => {
                        offers.settingsOpened();
                        return Promise.resolve({ ok: true });
                    }),
            },
        ];
    }

    private answer(req: http.IncomingMessage, res: http.ServerResponse, action: Action): void {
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
        void readRequestBody(req, MAX_BODY_CHARS)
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
