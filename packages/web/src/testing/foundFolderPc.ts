import { vi } from 'vitest';
import { questionData, questionGame, questionPlugin } from './buildQuestion.js';

/* A PC for the build question's own-folder press (FIRSTRUN-91): the game runs from ~/Games/soh,
 * which the manifest does not offer. The list it gives follows what it has been told yes to, as the
 * real one does (GAMEDIR-08, MAP-80), so each step of a press changes what the page is asked. */

export type Step = 'folder' | 'files' | 'start';

interface Told {
    folder: boolean;
    files: boolean;
    started: boolean;
}

/* the folder the PC offers: it can move to another after a refusal ("that folder is no longer the one
 * offered"), which makes a screen's facts older than the PC's list */
interface Offer {
    id: string;
    folder: string;
}

/* the folder's own place, listed alone and with everything the question asks about */
const placesFor = (folder: string) => {
    const places = [{ folder: '@a1b2', shown: folder, sub: null, files: ['*.o2r'], here: true }];
    return { places, asked: places };
};

function listFor(told: Told, declined: boolean, offer: Offer) {
    const source = { label: 'x', folder: '@a1b2', shown: offer.folder, blocked: false };
    const game = questionGame({
        sources: told.folder ? [source] : [],
        found: told.folder
            ? null
            : {
                  id: offer.id,
                  folder: offer.folder,
                  lines: [{ folder: offer.folder, files: 'the .o2r file' }],
                  ...placesFor(offer.folder),
              },
        build: {
            folder: told.folder ? '@a1b2' : null,
            missing: false,
            declined,
            ended: null,
        },
    });
    const plugin = questionPlugin({
        files: { ...questionPlugin().files, accepted: told.files },
        games: [game],
    });
    const job = told.started
        ? {
              id: 1,
              gameId: 'oot',
              folder: '@a1b2',
              state: 'running' as const,
              total: 10,
              done: 0,
              built: 0,
              upToDate: 0,
              failed: 0,
              notes: [],
              failures: [],
          }
        : null;
    return questionData(plugin, { job });
}

export function foundFolderPc(opts: {
    refuse: Step | null;
    /** refuses the step the first time only */
    once?: boolean;
    declined?: boolean;
    /** after the first refusal the PC offers this folder instead, under a new offer id */
    movesTo?: Offer;
    gate?: Promise<void>;
}) {
    let refused = 0;
    let offer: Offer = { id: 'offer-1', folder: '~/Games/soh' };
    /* the offer id each folder yes named */
    const folderAnswers: string[] = [];
    const told: Told = { folder: false, files: false, started: false };
    const posts: string[] = [];
    const reply = (status: number, body: unknown) =>
        Promise.resolve(new Response(JSON.stringify(body), { status }));
    const steps: Record<string, [Step, keyof Told]> = {
        '/api/plugins/game-folder': ['folder', 'folder'],
        '/api/plugins/files': ['files', 'files'],
        '/api/jobs/start': ['start', 'started'],
    };
    const fetchFake = vi.fn(async (url: string, init?: { body?: unknown }) => {
        if (url === '/api/plugins') return reply(200, listFor(told, opts.declined === true, offer));
        posts.push(url);
        await opts.gate;
        const step = steps[url];
        if (!step) return reply(200, {});
        /* like the daemon: a yes to a folder already agreed is refused, and so is one naming an offer
         * that is no longer the one listed */
        if (url === '/api/plugins/game-folder') {
            const sent: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
            const id = typeof sent === 'object' && sent !== null && 'id' in sent ? sent.id : null;
            folderAnswers.push(String(id));
            if (told.folder) return reply(400, { error: 'that folder is already agreed' });
            if (id !== offer.id)
                return reply(400, { error: 'that folder is no longer the one offered' });
        }
        if (step[0] === opts.refuse && !(opts.once === true && refused > 0)) {
            refused += 1;
            if (opts.movesTo) offer = opts.movesTo;
            return reply(400, { error: `the PC refused the ${opts.refuse} step` });
        }
        told[step[1]] = true;
        return reply(200, {});
    });
    return { fetchFake, posts, folderAnswers };
}
