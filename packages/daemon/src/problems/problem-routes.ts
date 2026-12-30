import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import type { z } from 'zod';
import {
    PageProblemBodySchema,
    ReportedBodySchema,
    type PageProblemBody,
    type ProblemMessagesResponse,
    type ProblemRecord,
    type ProblemsResponse,
} from '@gameslate/sdk';
import { CROSS_ORIGIN, fromOwnPage } from '../network/access.js';
import { readRequestBody } from '../config/boundaries.js';
import { namedPositions } from './code-positions.js';
import type { ProblemLog } from './problem-log.js';
import type { Route } from '../http/routes.js';

/*
 * The problem routes (docs/specs/reports.md, REPORTS-20), from GameSlate's own page only:
 *   GET  /api/problems            the records, as Settings lists them
 *   POST /api/problems/page       { kind, script?, at? }: the page's own failure, numbers only
 *   POST /api/problems/reported   { ids }: the tester opened or copied a report of these
 *   GET  /api/problems/messages   the plugins' own words, by problem id: the PC only (REPORTS-26)
 * None returns or opens an issue link, and none sends anything off the PC (REPORTS-05): the page
 * builds the report from the tester's tap.
 */

const MAX_BODY_CHARS = 2000;
/* where vite writes the web build's maps, as their `sources` are relative to (REPORTS-22) */
const WEB_MAP_HOME = 'packages/web/dist/assets';

export interface ProblemRoutesOptions {
    log: ProblemLog;
    coreVersion: string;
    webDistDir: string;
    /** `process.platform` and arch */
    os: string;
}

/** The page's failure as a record: its position kept only as the source file and line the
 * current web build's map gives it (REPORTS-18). A script of another build is expected (a page
 * loaded before a deploy); a script of this build without its map is said. */
export function pageRecord(
    body: PageProblemBody,
    webDistDir: string,
    say: (line: string) => void = line => console.error(line),
): ProblemRecord {
    if (body.kind === 'map-not-drawn')
        return { source: 'page', kind: body.kind, reason: body.reason };
    const base: ProblemRecord = { source: 'page', kind: body.kind };
    if (!body.script || !body.at) return base;
    const script = path.join(webDistDir, 'assets', body.script);
    if (!fs.existsSync(script)) return base;
    const [at] = namedPositions({ file: `${script}.map`, home: WEB_MAP_HOME }, [body.at], say);
    return at ? { ...base, at } : base;
}

/* the problem log can't be read: the page says so rather than "none recorded" */
export const PROBLEM_LOG_UNREADABLE = 'PROBLEM_LOG_UNREADABLE';

export class ProblemRoutes {
    constructor(private readonly opts: ProblemRoutesOptions) {}

    response(): ProblemsResponse {
        return {
            coreVersion: this.opts.coreVersion,
            os: this.opts.os,
            problems: this.opts.log.views(),
        };
    }

    routes(): Route[] {
        return [
            {
                method: 'GET',
                path: '/api/problems',
                who: 'paired',
                handle: (req, res) => this.answer(req, res, null),
            },
            {
                method: 'GET',
                path: '/api/problems/messages',
                /* a plugin's text may carry what it read: never to a phone, which may be a
                 * guest's (REPORTS-26) */
                who: 'pc',
                handle: (req, res) =>
                    this.answer(req, res, null, (): ProblemMessagesResponse => ({
                        messages: this.opts.log.messages(),
                    })),
            },
            {
                method: 'POST',
                path: '/api/problems/page',
                /* a page's own problems, from any screen (PAIRING-16) */
                who: 'paired',
                handle: (req, res) =>
                    this.answer(req, res, {
                        schema: PageProblemBodySchema,
                        run: page => this.opts.log.add(pageRecord(page, this.opts.webDistDir)),
                    }),
            },
            {
                method: 'POST',
                path: '/api/problems/reported',
                who: 'paired',
                handle: (req, res) =>
                    this.answer(req, res, {
                        schema: ReportedBodySchema,
                        run: body => this.opts.log.markReported(body.ids),
                    }),
            },
        ];
    }

    /* a GET answers `view` (the list unless it names another); a POST runs its action on the
     * checked body, then answers the list */
    private answer<T, V = ProblemsResponse>(
        req: http.IncomingMessage,
        res: http.ServerResponse,
        action: { schema: z.ZodType<T, z.ZodTypeDef, unknown>; run: (body: T) => void } | null,
        view?: () => V,
    ): void {
        const reply = (status: number, body: unknown) => {
            res.writeHead(status, {
                'Content-Type': 'application/json',
                'Cache-Control': 'no-store',
            });
            res.end(JSON.stringify(body));
        };
        if (!fromOwnPage(req)) return reply(403, { error: CROSS_ORIGIN });
        if (this.opts.log.unreadable) return reply(503, { error: PROBLEM_LOG_UNREADABLE });
        if (!action) return reply(200, view ? view() : this.response());
        void readRequestBody(req, MAX_BODY_CHARS).then(
            body => {
                if (body.kind === 'too-large') return reply(413, { error: 'too large' });
                let parsed: unknown;
                try {
                    parsed = JSON.parse(body.text);
                } catch {
                    /* Recovered: a body that is not JSON is answered with 400 */
                    return reply(400, { error: 'the body is not JSON' });
                }
                const checked = action.schema.safeParse(parsed);
                if (!checked.success) return reply(400, { error: 'invalid body' });
                try {
                    action.run(checked.data);
                } catch (e) {
                    /* Reported: a bug to see in the log, as a route's throw is (http-routes.ts) */
                    console.error(`[gameslate] ${req.method} ${req.url} failed:`, e);
                    return reply(500, { error: 'Internal Server Error' });
                }
                reply(200, this.response());
            },
            () => reply(400, { error: 'the body could not be read' }),
        );
    }
}
