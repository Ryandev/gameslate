import type http from 'node:http';
import { z } from 'zod';
import { PluginIdSchema, Sha256Schema } from '@gameslate/sdk';
import { readRequestBody } from '../boundaries.js';
import type { Route } from '../routes.js';
import type { PluginInstaller } from './installer.js';

/*
 * The cog's routes for plugins added by URL, all POST with the pairing token:
 *   /api/plugins/preview      { url }           → { preview }: what the URL holds, nothing installed
 *   /api/plugins/install      { url, sha256 }   install it, if its zip is still the one previewed
 *   /api/plugins/update       { pluginId, sha256 }  install the pending update the player saw
 *   /api/plugins/rollback     { pluginId }      back to the version kept
 *   /api/plugins/remove       { pluginId }      delete an installed plugin
 *   /api/plugins/hide         { pluginId, hidden }  hide or show a preset
 *   /api/plugins/auto-update  { pluginId, on }
 *   /api/plugins/check        {}                re-read every manifest URL (the cog opened)
 */

const MAX_BODY_CHARS = 4000;
/** The refusal for a screen without the pairing token (server.ts `allowsChange`, `refuseChange`). */
export const NOT_PAIRED =
    "this screen isn't paired: open the pairing link `gameslate pair` prints on the PC";
/* the cog opening again within this doesn't fetch again */
const CHECK_THROTTLE_MS = 60_000;

const Url = z.string().min(1).max(2000);
const Id = z.object({ pluginId: PluginIdSchema });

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
    '/api/plugins/update': async (i, body) => {
        const r = Id.extend({ sha256: Sha256Schema }).parse(body);
        await i.update(r.pluginId, r.sha256);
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
        private readonly now: () => number,
    ) {}

    /** Re-reads the manifest URLs unless that was done within the last minute. */
    private async checkSoon(): Promise<unknown> {
        if (this.now() - this.lastCheckAt >= CHECK_THROTTLE_MS) {
            this.lastCheckAt = this.now();
            await this.installer.checkForUpdates();
        }
        return { ok: true };
    }

    /** The routes above. `authorized`: may this request change the PC (the pairing token)? */
    routes(authorized: (req: http.IncomingMessage) => boolean): Route[] {
        const actions: Array<[string, Action]> = [
            ...Object.entries(ACTIONS),
            ['/api/plugins/check', () => this.checkSoon()],
        ];
        return actions.map(([pathname, action]) => ({
            method: 'POST',
            path: pathname,
            handle: (req, res) => this.answer(req, res, action, authorized(req)),
        }));
    }

    private answer(
        req: http.IncomingMessage,
        res: http.ServerResponse,
        action: Action,
        authorized: boolean,
    ): void {
        const reply = (status: number, body: unknown) => {
            res.writeHead(status, {
                'Content-Type': 'application/json',
                'Cache-Control': 'no-store',
            });
            res.end(JSON.stringify(body));
        };
        if (!authorized) {
            reply(403, { error: NOT_PAIRED });
            return;
        }
        void readRequestBody(req, MAX_BODY_CHARS)
            .then(async body => {
                if (body.kind === 'too-large') return reply(413, { error: 'too large' });
                let parsed: unknown;
                try {
                    parsed = body.text ? JSON.parse(body.text) : {};
                } catch {
                    return reply(400, { error: 'the body is not JSON' });
                }
                try {
                    reply(200, await action(this.installer, parsed));
                } catch (e) {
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
