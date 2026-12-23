import { randomUUID } from 'node:crypto';
import type http from 'node:http';
import { z } from 'zod';
import { CROSS_ORIGIN, fromOwnPage } from '../network/access.js';
import { readRequestBody } from '../config/boundaries.js';
import type { FetchFn } from '../install/fetch-plugin.js';
import type { Route } from '../http/routes.js';
import { checkFraming, type FrameCheck } from './frame-check.js';
import { fetchGuideIcon } from './icon/icon-fetch.js';
import { GUIDE_URL_MAX_CHARS, parseGuideUrl } from './guide-url.js';
import { addGuide, guideFrameOrigins, removeGuide, type Guides } from './guide-store.js';

/*
 * The guide routes (docs/specs/guides.md, GUIDES-10), from GameSlate's own page only:
 *   GET  /api/guides          every saved guide, by game, and `frameOrigins`: the origins the page
 *                             is allowed to frame now (a page loaded earlier was served fewer)
 *   POST /api/guides          { gameId, url, name? }: checks the address, asks the site once
 *                             whether it can be framed, saves; answers the guide and the list
 *   POST /api/guides/remove   { gameId, id }
 *   GET  /api/guides/icon/<id>  the site's icon as the PC made it (a 64-pixel PNG), or 404
 * The requests that leave the PC are the frame check and the icon (the site's /favicon.ico), at a
 * save only, to the address the player gave, through the fetch it was handed (the public-only
 * one): never from a saved value the player didn't type.
 */

const MAX_BODY_CHARS = GUIDE_URL_MAX_CHARS + 600;

export const AddBodySchema = z
    .object({
        gameId: z.string().min(1).max(80),
        url: z.string().max(GUIDE_URL_MAX_CHARS + 200),
        name: z.string().max(200).optional(),
    })
    .strict();
export const RemoveBodySchema = z
    .object({ gameId: z.string().min(1).max(80), id: z.string().min(1).max(80) })
    .strict();

export interface GuideStore {
    guides: Guides;
    setGuides(next: Guides): void;
    guideIcon(id: string): Buffer | null;
    setGuideIcon(id: string, png: Buffer): void;
    removeGuideIcon(id: string): void;
}

export class GuideRoutes {
    constructor(
        private readonly store: GuideStore,
        /** how the PC asks a site about framing; absent, a guide is saved with `unknown` */
        private readonly checkFetch: FetchFn | undefined = undefined,
        private readonly makeId: () => string = randomUUID,
        /** told after a save or a removal, so every open screen reads the list again (GUIDES-18) */
        private readonly onChange: () => void = () => undefined,
    ) {}

    /** The origins the page's `frame-src` allows: those of the saved guides (GUIDES-06). */
    frameOrigins(): string[] {
        return guideFrameOrigins(this.store.guides);
    }

    routes(): Route[] {
        return [
            {
                method: 'GET',
                path: '/api/guides',
                who: 'anyone',
                handle: (req, res) => this.list(req, res),
            },
            {
                method: 'POST',
                path: '/api/guides',
                who: 'paired',
                handle: (req, res) => this.add(req, res),
            },
            {
                method: 'POST',
                path: '/api/guides/remove',
                who: 'paired',
                handle: (req, res) => this.remove(req, res),
            },
            {
                method: 'GET',
                path: '/api/guides/icon/',
                who: 'anyone',
                prefix: true,
                handle: (req, res, rest) => this.icon(req, res, rest),
            },
        ];
    }

    private list(req: http.IncomingMessage, res: http.ServerResponse): void {
        if (!fromOwnPage(req)) return reply(res, 403, { error: CROSS_ORIGIN });
        reply(res, 200, this.listing());
    }

    /** The list and what the page may frame now (GUIDES-16). */
    private listing(): { guides: Guides; frameOrigins: string[] } {
        return { guides: this.store.guides, frameOrigins: this.frameOrigins() };
    }

    private add(req: http.IncomingMessage, res: http.ServerResponse): void {
        this.withBody(req, res, AddBodySchema, async body => {
            const parsed = parseGuideUrl(body.url);
            if (!parsed.ok) return reply(res, 400, { error: parsed.problem });
            const named = body.name ? { name: body.name } : {};
            /* every check that doesn't need the site, before it is asked: a save that must fail
             * (a duplicate, the 13th guide, a name too long) never contacts it */
            const dry = addGuide(
                this.store.guides,
                body.gameId,
                { url: parsed.url, ...named },
                '-',
            );
            if (!dry.ok) return reply(res, 400, { error: dry.problem });
            const [{ verdict, via }, icon] = await Promise.all([
                this.frameOf(parsed.url),
                this.checkFetch ? fetchGuideIcon(this.checkFetch, parsed.origin) : null,
            ]);
            /* the list as it is now: another save may have landed while the site was asked */
            const id = this.makeId();
            const kept = icon !== null && this.keepIcon(id, icon);
            const added = addGuide(
                this.store.guides,
                body.gameId,
                { url: parsed.url, frame: verdict, via, icon: kept, ...named },
                id,
            );
            if (!added.ok) {
                this.store.removeGuideIcon(id);
                return reply(res, 400, { error: added.problem });
            }
            try {
                this.store.setGuides(added.guides);
            } catch (e) {
                this.store.removeGuideIcon(id);
                throw e;
            }
            this.onChange();
            reply(res, 200, { guide: added.guide, ...this.listing() });
        });
    }

    private remove(req: http.IncomingMessage, res: http.ServerResponse): void {
        this.withBody(req, res, RemoveBodySchema, body => {
            const next = removeGuide(this.store.guides, body.gameId, body.id);
            if (next === null) return reply(res, 404, { error: 'no such guide' });
            this.store.setGuides(next);
            this.store.removeGuideIcon(body.id);
            this.onChange();
            reply(res, 200, this.listing());
        });
    }

    /* an <img> of GameSlate's own page: only a saved guide's icon, and only the PNG the PC made */
    private icon(req: http.IncomingMessage, res: http.ServerResponse, id: string): void {
        if (!fromOwnPage(req)) return reply(res, 403, { error: CROSS_ORIGIN });
        const known = Object.values(this.store.guides)
            .flat()
            .some(g => g.id === id && g.icon);
        const png = known && /^[A-Za-z0-9_-]{1,80}$/.test(id) ? this.store.guideIcon(id) : null;
        if (png === null) return reply(res, 404, { error: 'no such icon' });
        res.writeHead(200, {
            'Content-Type': 'image/png',
            'Content-Length': png.length,
            'Cache-Control': 'no-cache',
        });
        res.end(png);
    }

    /** Keeps the icon; false when it can't be written: the guide is then saved with no icon, never
     * one its tab would draw as a broken picture. */
    private keepIcon(id: string, png: Buffer): boolean {
        try {
            this.store.setGuideIcon(id, png);
            return true;
        } catch (e) {
            /* Recovered: a failed icon save is logged and reported to the caller as not kept
             * (false); the guide itself is unaffected */
            console.error(`[gameslate] Could not keep the icon of guide ${id}:`, e);
            return false;
        }
    }

    private frameOf(url: string): Promise<FrameCheck> {
        return this.checkFetch
            ? checkFraming(this.checkFetch, url)
            : Promise.resolve({ verdict: 'unknown', via: [] });
    }

    /* a changing route: own page only, a small JSON body checked once at the boundary */
    private withBody<T>(
        req: http.IncomingMessage,
        res: http.ServerResponse,
        schema: z.ZodType<T, z.ZodTypeDef, unknown>,
        run: (body: T) => void | Promise<void>,
    ): void {
        if (!fromOwnPage(req)) return reply(res, 403, { error: CROSS_ORIGIN });
        void readRequestBody(req, MAX_BODY_CHARS).then(
            async body => {
                if (body.kind === 'too-large') return reply(res, 413, { error: 'too large' });
                let json: unknown;
                try {
                    json = JSON.parse(body.text);
                } catch {
                    /* Recovered: a body that is not JSON is answered with 400 */
                    return reply(res, 400, { error: 'the body is not JSON' });
                }
                const checked = schema.safeParse(json);
                if (!checked.success) return reply(res, 400, { error: 'invalid body' });
                try {
                    await run(checked.data);
                } catch (e) {
                    /* Reported: a bug to see in the log, as a route's throw is (http-routes.ts) */
                    console.error(`[gameslate] ${req.method} ${req.url} failed:`, e);
                    if (!res.headersSent) reply(res, 500, { error: 'Internal Server Error' });
                }
            },
            () => reply(res, 400, { error: 'the body could not be read' }),
        );
    }
}

function reply(res: http.ServerResponse, status: number, body: unknown): void {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
}
