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
            /* the folder is drawn while it still waits for its yes; once agreed it is a folder the PC offers */
            expect(document.body.textContent?.includes('~/Games/soh')).toBe(step === 'folder');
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

describe('FIRSTRUN-97: a press sends exactly what the question shows, never a newer fact', () => {
    it('the PC moves the folder it offers while a press is refused: the question shows the new folder first, and the next press agrees to that one', async () => {
        fake();
        const pc = foundFolderPc({
            refuse: 'folder',
            once: true,
            movesTo: { id: 'offer-2', folder: '~/Games/other' },
        });
        vi.stubGlobal('fetch', pc.fetchFake);
        await open();
        expect(document.body.textContent).toContain('~/Games/soh');
        act(() => named('Build maps')[0]?.click());
        await settle(10);
        expect(alertText()).toContain('the PC refused the folder step');
        /* the player looks again: what is drawn is the folder the PC offers now, and the buttons wait
         * out the quiet time as for any new question */
        expect(document.body.textContent).toContain('~/Games/other');
        expect(document.body.textContent).not.toContain('~/Games/soh');
        expect(named('Build maps')[0]?.disabled).toBe(true);
        act(() => {
            vi.advanceTimersByTime(QUIET_MS + 1);
        });
        act(() => named('Build maps')[0]?.click());
        await settle(10);
        expect(pc.folderAnswers).toEqual(['offer-1', 'offer-2']);
        expect(dialogs()).toHaveLength(0);
    });
});

describe('FIRSTRUN-98: a retry after a refused start works, and Close puts the question away at once', () => {
    it('the PC refuses the start once: the folder is agreed by then, and the retry builds without agreeing to it again', async () => {
        fake();
        const pc = foundFolderPc({ refuse: 'start', once: true });
        vi.stubGlobal('fetch', pc.fetchFake);
        await open();
        act(() => named('Build maps')[0]?.click());
        await settle(10);
        expect(alertText()).toContain('the PC refused the start step');
        act(() => {
            vi.advanceTimersByTime(QUIET_MS + 1);
        });
        act(() => named('Build maps')[0]?.click());
        await settle(10);
        expect(pc.folderAnswers).toEqual(['offer-1']);
        expect(alertText()).not.toContain('already agreed');
        expect(pc.posts.at(-1)).toBe('/api/jobs/start');
        expect(dialogs()).toHaveLength(0);
    });

    it('the PC refuses the files step: one press of Close puts the question away', async () => {
        fake();
        const pc = foundFolderPc({ refuse: 'files' });
        vi.stubGlobal('fetch', pc.fetchFake);
        await open();
        act(() => named('Build maps')[0]?.click());
        await settle(10);
        expect(alertText()).toContain('the PC refused the files step');
        act(() => named('Close')[0]?.click());
        await settle(4);
        expect(dialogs()).toHaveLength(0);
    });
});

describe('FIRSTRUN-99: a refusal belongs to its moment', () => {
    it('the game closes after a refusal: the question goes with it, and does not come back with the old reason', async () => {
        fake();
        const pc = foundFolderPc({ refuse: 'files' });
        vi.stubGlobal('fetch', pc.fetchFake);
        const tree = (reading: boolean) => (
            <BuildAskedProvider>
                <BuildQuestionSlot
                    m={{ ...model(), gameState: reading ? {} : null } as unknown as AppModel}
                    mayChange
                    streaming
                    hold={false}
                />
            </BuildAskedProvider>
        );
        const r = render(tree(true));
        await settle(6);
        act(() => {
            vi.advanceTimersByTime(QUIET_MS + 1);
        });
        act(() => named('Build maps')[0]?.click());
        await settle(10);
        expect(alertText()).toContain('the PC refused the files step');
        r.rerender(tree(false));
        await settle(4);
        expect(dialogs()).toHaveLength(0);
        r.rerender(tree(true));
        await settle(6);
        expect(dialogs()).toHaveLength(1);
        expect(alertText()).toBe('');
    });
});
