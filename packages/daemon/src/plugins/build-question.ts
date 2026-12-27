import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import { z } from 'zod';
import { PluginIdSchema } from '@gameslate/sdk';
import { abortedBody, readRequestBody } from '../config/boundaries.js';
import { CROSS_ORIGIN, fromOwnPage } from '../network/access.js';
import type { Route } from '../http/routes.js';

/*
 * "Not now" to "Build the maps for <game>?" (docs/specs/first-run.md, FIRSTRUN-12): which games
 * the player said not now to, by the game's id and its plugin's id and nothing else, in
 * `<configDir>/build-question.json`. The core keeps it, so a plugin can't make the question come
 * back by crashing or by changing its text. It is the question's memory only: it grants nothing and
 * starts nothing, and a file that can't be read is taken as no one said not now (the question
 * asks, a build still needs the player's press).
 */

const FILE = 'build-question.json';
const MAX_ENTRIES = 500;
const MAX_BODY_CHARS = 1000;
const ID = z.string().min(1).max(200);

const EntrySchema = z.object({ gameId: ID, pluginId: PluginIdSchema }).strict();
const FileSchema = z.object({ declined: z.array(EntrySchema).max(MAX_ENTRIES) }).strict();
const BodySchema = EntrySchema.extend({ declined: z.boolean() }).strict();

export type DeclinedBuild = z.infer<typeof EntrySchema>;

/** The refusal for a game no loaded plugin offers. */
export const UNKNOWN_GAME = 'no plugin offers that game';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export class BuildQuestion {
    private entries: DeclinedBuild[] = [];
    private offers: (entry: DeclinedBuild) => boolean = () => true;

    constructor(
        private readonly configDir: string,
        private readonly log: (line: string) => void,
    ) {
        this.entries = this.load();
    }

    private get file(): string {
        return path.join(this.configDir, FILE);
    }

    private load(): DeclinedBuild[] {
        let text: string;
        try {
            text = fs.readFileSync(this.file, 'utf8');
        } catch (e) {
            /* Recovered: no file is a PC where no one said not now; any other read failure is
             * logged and read the same way: the question asks, nothing builds */
            if (!(e instanceof Error && 'code' in e && e.code === 'ENOENT'))
                this.log(`[gameslate] the build question's memory can't be read: ${errorText(e)}`);
            return [];
        }
        try {
            return FileSchema.parse(JSON.parse(text)).declined;
        } catch (e) {
            /* Recovered: a damaged memory is logged and read as empty, as above */
            this.log(`[gameslate] the build question's memory is damaged: ${errorText(e)}`);
            return [];
        }
    }

    /** Whether a loaded plugin offers this game: an answer for any other is refused, so a device
     * let in can't fill the memory with made-up games. */
    offeredBy(offers: (entry: DeclinedBuild) => boolean): void {
        this.offers = offers;
    }

    /** Whom the player said not now to. */
    declined(): readonly DeclinedBuild[] {
        return this.entries;
    }

    /** Whether the player said not now to this game of this plugin (the PC puts it in
     * `GET /api/plugins`, so every screen reads one memory). */
    isDeclined(gameId: string, pluginId: string): boolean {
        return this.entries.some(e => e.gameId === gameId && e.pluginId === pluginId);
    }

    /** Remembers (or forgets) a not now; null when kept, else why not, in the core's words. */
    set(entry: DeclinedBuild, declined: boolean): string | null {
        const others = this.entries.filter(
            e => !(e.gameId === entry.gameId && e.pluginId === entry.pluginId),
        );
        const next = declined ? [...others, entry] : others;
        if (next.length > MAX_ENTRIES) return "GameSlate can't remember any more games";
        try {
            fs.mkdirSync(this.configDir, { recursive: true, mode: 0o700 });
            const tmp = `${this.file}.tmp`;
            fs.writeFileSync(tmp, `${JSON.stringify({ declined: next }, null, 2)}\n`, {
                mode: 0o600,
            });
            fs.renameSync(tmp, this.file);
        } catch (e) {
            /* Recovered: a memory that can't be written is logged and said, and the question
             * stays as it was */
            this.log(`[gameslate] the build question's memory can't be written: ${errorText(e)}`);
            return "GameSlate couldn't save that";
        }
        this.entries = next;
        return null;
    }

    /** `POST` one answer, for a paired device or the PC (PAIRING-16): the memory itself is read in
     * `GET /api/plugins`. */
    routes(): Route[] {
        const send = (res: http.ServerResponse, status: number, body: unknown) => {
            res.writeHead(status, {
                'Content-Type': 'application/json',
                'Cache-Control': 'no-store',
            });
            res.end(JSON.stringify(body));
        };
        return [
            {
                method: 'POST',
                path: '/api/build-question',
                who: 'paired',
                handle: (req, res) => {
                    /* another site's page in the PC's own browser may not write or clear an answer */
                    if (!fromOwnPage(req)) return send(res, 403, { error: CROSS_ORIGIN });
                    readRequestBody(req, MAX_BODY_CHARS).then(body => {
                        if (body.kind === 'too-large')
                            return send(res, 413, { error: 'too large' });
                        const parsed = parseBody(body.text);
                        if (parsed === null) return send(res, 400, { error: 'invalid body' });
                        const { declined, ...entry } = parsed;
                        if (!this.offers(entry)) return send(res, 400, { error: UNKNOWN_GAME });
                        const problem = this.set(entry, declined);
                        if (problem !== null) return send(res, 500, { error: problem });
                        send(res, 200, { ok: true });
                    }, abortedBody(res));
                },
            },
        ];
    }
}

function parseBody(text: string): z.infer<typeof BodySchema> | null {
    try {
        const checked = BodySchema.safeParse(JSON.parse(text || '{}'));
        return checked.success ? checked.data : null;
    } catch {
        /* Recovered: a body that is not JSON is not a valid answer: the caller refuses it */
        return null;
    }
}
