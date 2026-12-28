import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppModel } from '../hooks/useAppModel.js';
import { MayChange } from '../panels/PluginFiles.js';
import { foundFolderPc } from '../testing/foundFolderPc.js';
import { state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { NoMap } from './MapSlot.js';

/* The empty Map's own Build maps for the running game's own folder, against a PC whose list changes
 * after each yes it takes (FIRSTRUN-12, 91): the ask the player pressed stays, with the PC's reason,
 * and no second ask with live buttons appears under it. */

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

const model = () =>
    ({
        gameId: 'oot',
        gameState: state({ phase: 'in_stage', locationId: 'field' }),
        pack: { buildsAssets: true },
        localAssets: { extraction: 'not-built' },
        loc: { locationTitle: 'Field', locMeta: undefined },
        nudge: { nudgeCard: null, runMapNudge: () => Promise.resolve() },
        registryStatus: 'ready',
        mapsOlderBy: null,
        shell: { openPlugin: () => undefined },
        live: { consent: null },
    }) as unknown as Parameters<typeof NoMap>[0]['m'] & AppModel;

const settle = async (times: number) => {
    for (let i = 0; i < times; i++) await act(async () => {});
};

describe('FIRSTRUN-91: the Map’s own Build maps keeps its ask while the press goes, and says a later refusal', () => {
    for (const step of ['folder', 'files', 'start'] as const) {
        it(`the PC refuses the ${step} step: the one ask stays, with the PC's reason, after a Not now`, async () => {
            vi.useFakeTimers({
                toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
            });
            const pc = foundFolderPc({ refuse: step, declined: true });
            vi.stubGlobal('fetch', pc.fetchFake);
            const r = render(
                <MayChange.Provider value>
                    <NoMap m={model()} />
                </MayChange.Provider>,
            );
            await settle(8);
            r.click(r.button('Build maps'));
            await settle(2);
            expect(r.container.textContent?.match(/Allow and build/g)).toHaveLength(1);
            r.click(r.button('Allow and build'));
            await settle(10);
            expect(r.container.textContent).toContain(`the PC refused the ${step} step`);
            expect(r.container.textContent?.match(/Allow and build/g)).toHaveLength(1);
            expect(r.button('Allow and build')?.disabled).toBe(false);
            r.unmount();
        });
    }
});

describe('FIRSTRUN-99: the Map’s refused press is let go with its question', () => {
    it('the game closes after a refusal and returns: the Map asks afresh, with its one ask, not held by the old press', async () => {
        vi.useFakeTimers({
            toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
        });
        const pc = foundFolderPc({ refuse: 'files', declined: true });
        vi.stubGlobal('fetch', pc.fetchFake);
        const tree = (reading: boolean) => (
            <MayChange.Provider value>
                <NoMap m={{ ...model(), gameState: reading ? model().gameState : null }} />
            </MayChange.Provider>
        );
        const r = render(tree(true));
        await settle(8);
        r.click(r.button('Build maps'));
        await settle(2);
        r.click(r.button('Allow and build'));
        await settle(10);
        expect(r.container.textContent).toContain('the PC refused the files step');
        r.rerender(tree(false));
        await settle(6);
        r.rerender(tree(true));
        await settle(8);
        /* nothing of the old press is held: the Map's own ask for the files shows as at first */
        expect(r.container.textContent).not.toContain('the PC refused the files step');
        expect(r.container.textContent?.match(/Allow and build/g)).toHaveLength(1);
        r.unmount();
    });
});

describe('FIRSTRUN-97: the Map’s own Build maps sends exactly what its ask shows', () => {
    it('the PC moves the folder it offers while a press is refused: the ask shows the new folder, and the next press agrees to that one', async () => {
        vi.useFakeTimers({
            toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
        });
        const pc = foundFolderPc({
            refuse: 'folder',
            once: true,
            declined: true,
            movesTo: { id: 'offer-2', folder: '~/Games/other' },
        });
        vi.stubGlobal('fetch', pc.fetchFake);
        const r = render(
            <MayChange.Provider value>
                <NoMap m={model()} />
            </MayChange.Provider>,
        );
        await settle(8);
        r.click(r.button('Build maps'));
        await settle(2);
        expect(r.container.textContent).toContain('~/Games/soh');
        r.click(r.button('Allow and build'));
        await settle(10);
        expect(r.container.textContent).toContain('the PC refused the folder step');
        expect(r.container.textContent).toContain('~/Games/other');
        expect(r.container.textContent).not.toContain('~/Games/soh');
        r.click(r.button('Allow and build'));
        await settle(10);
        expect(pc.folderAnswers).toEqual(['offer-1', 'offer-2']);
        r.unmount();
    });
});
