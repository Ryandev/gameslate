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

function listFor(told: Told, declined: boolean) {
    const source = { label: 'x', folder: '@a1b2', shown: '~/Games/soh', blocked: false };
    const game = questionGame({
        sources: told.folder ? [source] : [],
        found: told.folder
            ? null
            : {
                  id: 'offer-1',
                  folder: '~/Games/soh',
                  lines: [{ folder: '~/Games/soh', files: 'the .o2r file' }],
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
    gate?: Promise<void>;
}) {
    let refused = 0;
    const told: Told = { folder: false, files: false, started: false };
    const posts: string[] = [];
    const reply = (status: number, body: unknown) =>
        Promise.resolve(new Response(JSON.stringify(body), { status }));
    const steps: Record<string, [Step, keyof Told]> = {
        '/api/plugins/game-folder': ['folder', 'folder'],
        '/api/plugins/files': ['files', 'files'],
        '/api/jobs/start': ['start', 'started'],
    };
    const fetchFake = vi.fn(async (url: string) => {
        if (url === '/api/plugins') return reply(200, listFor(told, opts.declined === true));
        posts.push(url);
        await opts.gate;
        const step = steps[url];
        if (!step) return reply(200, {});
        if (step[0] === opts.refuse && !(opts.once === true && refused > 0)) {
            refused += 1;
            return reply(400, { error: `the PC refused the ${opts.refuse} step` });
        }
        told[step[1]] = true;
        return reply(200, {});
    });
    return { fetchFake, posts };
}
