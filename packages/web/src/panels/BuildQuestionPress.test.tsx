import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppModel } from '../hooks/useAppModel.js';
import { QUIET_MS } from '../hooks/useQuietAfter.js';
import { foundFolderPc } from '../testing/foundFolderPc.js';
import { render } from '../testing/render.js';
import { BuildAskedProvider, BuildQuestionSlot } from './BuildQuestionSlot.js';

/* One press of Build maps, through the slot, against a PC whose list changes after each yes it takes
 * (FIRSTRUN-91): a refusal at any later step is said in the question, which stays the question
 * pressed until the press settles. */

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

const model = () =>
    ({
        gameId: 'oot',
        gameState: {},
        pack: { buildsAssets: true },
        live: { consent: null },
    }) as unknown as AppModel;

const settle = async (times: number) => {
    for (let i = 0; i < times; i++) await act(async () => {});
};

async function open() {
    const r = render(
        <BuildAskedProvider>
            <BuildQuestionSlot m={model()} mayChange streaming hold={false} />
        </BuildAskedProvider>,
    );
    await settle(6);
    act(() => {
        vi.advanceTimersByTime(QUIET_MS + 1);
    });
    return r;
}
const dialogs = () => document.body.querySelectorAll('[role="dialog"]');
const named = (name: string) =>
    [...document.body.querySelectorAll('button')].filter(b => b.textContent === name);
const alertText = () => document.body.querySelector('[role="alert"]')?.textContent ?? '';
const fake = () =>
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });

describe('FIRSTRUN-91: a refusal after the first yes is still said, in the question pressed', () => {
    for (const step of ['folder', 'files', 'start'] as const) {
        it(`the PC refuses the ${step} step of a ~/Games/soh press: the question stays, says why, and its buttons are live again`, async () => {
            fake();
            const pc = foundFolderPc({ refuse: step });
            vi.stubGlobal('fetch', pc.fetchFake);
            await open();
            expect(dialogs()).toHaveLength(1);
            act(() => named('Build maps')[0]?.click());
            await settle(10);
            expect(dialogs()).toHaveLength(1);
            expect(alertText()).toContain(`the PC refused the ${step} step`);
            expect(named('Build maps')).toHaveLength(1);
            expect(named('Close')).toHaveLength(1);
            expect(document.body.textContent).toContain('~/Games/soh');
        });
    }

    it('a retry after a refused step presses what the PC asks now, and builds', async () => {
        fake();
        const pc = foundFolderPc({ refuse: 'files', once: true });
        vi.stubGlobal('fetch', pc.fetchFake);
        await open();
        act(() => named('Build maps')[0]?.click());
        await settle(10);
        expect(alertText()).toContain('the PC refused the files step');
        act(() => {
            vi.advanceTimersByTime(QUIET_MS + 1);
        });
        act(() => named('Build maps')[0]?.click());
        await settle(10);
        expect(pc.posts.filter(p => p === '/api/plugins/game-folder')).toHaveLength(1);
        expect(pc.posts.at(-1)).toBe('/api/jobs/start');
        expect(dialogs()).toHaveLength(0);
    });

    it('while a step is being answered the question stays, busy, and nothing is asked twice', async () => {
        fake();
        let release = (): void => undefined;
        const gate = new Promise<void>(resolve => {
            release = resolve;
        });
        const pc = foundFolderPc({ refuse: null, gate });
        vi.stubGlobal('fetch', pc.fetchFake);
        await open();
        act(() => named('Build maps')[0]?.click());
        await settle(4);
        expect(dialogs()).toHaveLength(1);
        expect(named('Build maps')[0]?.disabled).toBe(true);
        release();
        await settle(12);
        expect(pc.posts).toEqual([
            '/api/plugins/game-folder',
            '/api/plugins/files',
            '/api/jobs/start',
        ]);
        expect(dialogs()).toHaveLength(0);
    });
});
