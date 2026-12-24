import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppModel } from '../hooks/useAppModel.js';
import { NoMap } from './MapSlot.js';
import { state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';

/* The Map with no map for the place, from the app model: what NoMap hands the placeholder. */
function model(over: object = {}): Parameters<typeof NoMap>[0]['m'] {
    return {
        gameId: 'g',
        gameState: state({ phase: 'title', locationId: 'menus' }),
        pack: undefined,
        localAssets: { extraction: 'built' },
        loc: { locationTitle: 'Menus', locMeta: undefined },
        nudge: { nudgeCard: null, runMapNudge: () => Promise.resolve() },
        registryStatus: 'ready',
        ...over,
    } as unknown as Pick<
        AppModel,
        'gameId' | 'gameState' | 'pack' | 'localAssets' | 'loc' | 'nudge' | 'registryStatus'
    >;
}

describe('NoMap', () => {
    it('MAP-35: a game on its title screen says the map shows once you are playing', () => {
        const t = render(<NoMap m={model()} />);
        expect(t.text()).toContain(
            "On the game's title screen: the map shows once you're playing.",
        );
    });

    const plugins = (job: object | null) => ({
        plugins: [],
        job,
        hidden: [],
        known: [],
        refused: [],
        installError: null,
        foldersError: null,
        blocks: { problem: null, games: [], folders: [] },
        reading: [],
    });
    const running = (gameId: string) => ({
        id: 1,
        gameId,
        folder: 'f',
        state: 'running',
        total: 10,
        done: 4,
        built: 4,
        upToDate: 0,
        failed: 0,
        notes: [],
        failures: [],
    });
    const stubPlugins = (body: object) => {
        const fetchFn = vi.fn(() => Promise.resolve(new Response(JSON.stringify(body))));
        vi.stubGlobal('fetch', fetchFn);
        return fetchFn;
    };
    const settle = () =>
        act(async () => {
            await new Promise(resolve => setTimeout(resolve, 0));
        });
    afterEach(() => vi.unstubAllGlobals());

    it("MAP-45: for a game whose maps the PC builds, the PC's running build of this game is said where the map will be; another game's build is not", async () => {
        const building = { pack: { buildsAssets: true }, localAssets: { extraction: 'not-built' } };
        stubPlugins(plugins(running('g')));
        const t = render(
            <NoMap m={model({ ...building, gameState: state({ locationId: 'e1m1' }) })} />,
        );
        await settle();
        expect(t.text()).toContain("Building this level's map…");
        /* the count is the notification area's (MAP-53), not the Map's */
        expect(t.text()).not.toContain('4 of 10');
        t.unmount();
        stubPlugins(plugins(running('other')));
        const other = render(
            <NoMap m={model({ ...building, gameState: state({ locationId: 'e1m1' }) })} />,
        );
        await settle();
        expect(other.text()).not.toContain('Building');
        expect(other.text()).toContain('none are built yet');
        other.unmount();
    });

    it('MAP-45: a failed build that built nothing says so; one where only some parts failed leaves the Map its own words', async () => {
        const building = { pack: { buildsAssets: true }, localAssets: { extraction: 'not-built' } };
        const m = () => model({ ...building, gameState: state({ locationId: 'e1m1' }) });
        stubPlugins(plugins({ ...running('g'), state: 'failed', done: 10, built: 0, failed: 10 }));
        const none = render(<NoMap m={m()} />);
        await settle();
        expect(none.text()).toContain('The map could not be built: 10 of 10 parts failed');
        none.unmount();
        stubPlugins(plugins({ ...running('g'), state: 'failed', done: 10, built: 9, failed: 1 }));
        const some = render(<NoMap m={m()} />);
        await settle();
        expect(some.text()).not.toContain('could not be built');
        some.unmount();
        /* one that built some, then stopped with a reason, says the reason */
        stubPlugins(
            plugins({
                ...running('g'),
                state: 'failed',
                built: 9,
                failed: 1,
                error: 'out of memory',
            }),
        );
        const why = render(<NoMap m={m()} />);
        await settle();
        expect(why.text()).toContain('The map could not be built: out of memory');
        why.unmount();
        /* a finished build is not said */
        stubPlugins(plugins({ ...running('g'), state: 'done', done: 10, built: 10 }));
        const done = render(<NoMap m={m()} />);
        await settle();
        expect(done.text()).not.toMatch(/Building|could not be built/);
        done.unmount();
    });

    it('MAP-45: a game whose maps the PC does not build asks the PC for no build', async () => {
        const fetchFn = stubPlugins(plugins(running('g')));
        const t = render(<NoMap m={model({ pack: { buildsAssets: false } })} />);
        await settle();
        expect(fetchFn).not.toHaveBeenCalled();
        t.unmount();
    });
});
