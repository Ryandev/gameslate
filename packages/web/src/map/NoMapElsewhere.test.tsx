import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppModel } from '../hooks/useAppModel.js';
import { NoMap } from './MapSlot.js';
import { state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { questionData, questionGame, questionPlugin } from '../testing/buildQuestion.js';
import { MayChange } from '../panels/PluginFiles.js';

/* The empty Map of a game while the PC builds another game's maps (MAP-578). */

const model = (): Parameters<typeof NoMap>[0]['m'] =>
    ({
        gameId: 'mm',
        gameState: state({ phase: 'in_stage', locationId: 'clock-town' }),
        pack: { buildsAssets: true },
        localAssets: { extraction: 'not-built' },
        loc: { locationTitle: 'Clock Town', locMeta: undefined },
        nudge: { nudgeCard: null, runMapNudge: () => Promise.resolve() },
        registryStatus: 'ready',
        mapsOlderBy: null,
        shell: { openGame: () => undefined },
        live: { consent: null },
    }) as unknown as Pick<
        AppModel,
        | 'gameId'
        | 'gameState'
        | 'pack'
        | 'localAssets'
        | 'loc'
        | 'nudge'
        | 'registryStatus'
        | 'mapsOlderBy'
        | 'shell'
        | 'live'
    >;

const job = (gameId: string, state: string) => ({
    id: 1,
    gameId,
    folder: 'f',
    state,
    total: 10,
    done: 4,
    built: 4,
    upToDate: 0,
    failed: 0,
    notes: [],
    failures: [],
});

const data = (running: ReturnType<typeof job> | null, own = false) =>
    questionData(
        questionPlugin({
            games: [
                questionGame({ id: 'oot', title: 'Ocarina of Time' }),
                /* after a Not now the Map keeps its own Build maps button (FIRSTRUN-12) */
                questionGame({
                    id: 'mm',
                    title: "Majora's Mask",
                    build: { folder: '~/Games/mm', missing: false, declined: own, ended: null },
                }),
            ],
        }),
        { job: running as never },
    );

const shown = async (body: object) => {
    vi.stubGlobal(
        'fetch',
        vi.fn(() => Promise.resolve(new Response(JSON.stringify(body)))),
    );
    const t = render(
        <MayChange.Provider value>
            <NoMap m={model()} />
        </MayChange.Provider>,
    );
    await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 0));
    });
    return t;
};

afterEach(() => vi.unstubAllGlobals());

describe('a second game while the PC builds another (MAP-578)', () => {
    it("MAP-578: names the game being built and that this game's can be built after it", async () => {
        const t = await shown(data(job('oot', 'running')));
        expect(t.text()).toContain('none are built yet');
        expect(t.text()).toContain('Maps for Ocarina of Time are being built on your PC');
        expect(t.text()).toContain("this game's can be built when that finishes");
        t.unmount();
    });

    it("MAP-578: while a build runs no Build maps button or ask of this game's is drawn, so the line that its build waits does not sit beside one", async () => {
        /* the PC offers no build of its own while any build runs (questionFor), even after a Not now */
        for (const own of [false, true]) {
            const t = await shown(data(job('oot', 'running'), own));
            expect(t.text()).toContain("this game's can be built when that finishes");
            expect(t.container.textContent).not.toContain('Build maps');
            expect(t.container.textContent).not.toContain('Allow and build');
            t.unmount();
        }
    });

    it('MAP-578: nothing is said when no build runs, when the other has ended, or for a build of this game', async () => {
        for (const body of [data(null), data(job('oot', 'done')), data(job('mm', 'running'))]) {
            const t = await shown(body);
            expect(t.text()).not.toContain('are being built on your PC');
            t.unmount();
        }
    });
});
