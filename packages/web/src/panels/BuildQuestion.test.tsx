import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { questionData, questionGame, questionPlugin } from '../testing/buildQuestion.js';
import { render } from '../testing/render.js';
import type { ConsentState } from '../session/consent-messages.js';
import { consentState, prompt } from '../testing/consent.js';
import { BUILD_LEAVES, BuildQuestion, BuildQuestionSlot } from './BuildQuestion.js';
import { MapsOwnButton } from './MapsOwnButton.js';
import { AskAgain } from './AskAgain.js';
import { MayChange } from './PluginFiles.js';
import {
    ANSWER_ELSEWHERE,
    BUILD_TIME_WORDS,
    FILES_NOT_FOUND,
    questionFor,
    type BuildQuestionFacts,
} from './buildQuestionRules.js';

/* "Build the maps for <game>?" on the page (FIRSTRUN-10 to 15). */

afterEach(() => vi.unstubAllGlobals());
const settle = () => act(async () => new Promise(resolve => setTimeout(resolve, 0)));

const factsOf = (over = {}): BuildQuestionFacts => {
    const found = questionFor({
        data: questionData(questionPlugin(over)),
        gameId: 'oot',
        reading: true,
        consent: null,
        declined: [],
    });
    if (found === null) throw new Error('the question is not asked');
    return found;
};
const api = () => ({
    acceptFiles: vi.fn(async () => {}),
    enableMaps: vi.fn(async () => {}),
    startJob: vi.fn(async () => {}),
});
const memory = () => ({ set: vi.fn(async () => {}) });

describe('the question', () => {
    it('FIRSTRUN-10: names the game as text, lists the files in the core’s words, says the time in fixed words, and offers Build maps and Not now', () => {
        const odd = questionPlugin({ games: [questionGame({ title: '<b>Odd</b> Game' })] });
        const r = render(
            <BuildQuestion facts={factsOf(odd)} api={api()} memory={memory()} mayChange />,
        );
        expect(r.container.querySelector('h2')?.textContent).toBe(
            'Build the maps for <b>Odd</b> Game?',
        );
        expect(r.container.querySelector('h2 b')).toBeNull();
        expect(r.container.textContent).toContain('the .o2r file');
        expect(r.container.textContent).toContain(BUILD_TIME_WORDS);
        expect(BUILD_TIME_WORDS).toBe(
            'This can take from a few minutes to about an hour. You can play meanwhile.',
        );
        expect(r.button('Build maps')).toBeDefined();
        expect(r.button('Not now')).toBeDefined();
    });

    it('FIRSTRUN-14: what a yes leaves behind is said plainly: the files stay allowed and map building stays on', () => {
        const r = render(
            <BuildQuestion facts={factsOf()} api={api()} memory={memory()} mayChange />,
        );
        expect(r.container.textContent).toContain(BUILD_LEAVES);
        expect(BUILD_LEAVES).toMatch(/stay allowed.*map building stays on/);
    });

    it('FIRSTRUN-10: it is a pop-up that scrolls, as the share sheet is, for a screen that can answer', () => {
        const r = render(
            <BuildQuestion facts={factsOf()} api={api()} memory={memory()} mayChange />,
        );
        expect(
            r.container.querySelector('.settings-backdrop .settings-modal[role="dialog"]'),
        ).not.toBeNull();
    });

    it('FIRSTRUN-10: Build maps presses the three steps with the files shown, and a refusal at a step is said in the PC’s words', async () => {
        const a = api();
        a.enableMaps.mockRejectedValueOnce(new Error('switch refused'));
        const r = render(<BuildQuestion facts={factsOf()} api={a} memory={memory()} mayChange />);
        r.click(r.button('Build maps'));
        await settle();
        expect(r.container.querySelector('[role="alert"]')?.textContent).toBe('switch refused');
        expect(a.acceptFiles).toHaveBeenCalledOnce();
        expect(a.startJob).not.toHaveBeenCalled();
        r.click(r.button('Build maps'));
        await settle();
        expect(a.startJob).toHaveBeenCalledWith('oot', '~/Games/oot');
    });

    it('FIRSTRUN-12: Not now is remembered by the core for that game and plugin', async () => {
        const m = memory();
        const r = render(<BuildQuestion facts={factsOf()} api={api()} memory={m} mayChange />);
        r.click(r.button('Not now'));
        await settle();
        expect(m.set).toHaveBeenCalledWith('oot', 'soh', true);
    });

    it('FIRSTRUN-13: a screen that may not change plugins sees the same question with no buttons, in the page and not a pop-up, and is told where to answer', () => {
        const r = render(
            <BuildQuestion facts={factsOf()} api={api()} memory={memory()} mayChange={false} />,
        );
        expect(r.container.textContent).toContain('Build the maps for Ocarina of Time?');
        expect(r.container.textContent).toContain(ANSWER_ELSEWHERE);
        expect(r.container.querySelector('button')).toBeNull();
        expect(r.container.querySelector('.settings-backdrop')).toBeNull();
    });

    it('FIRSTRUN-07: a record of what was allowed that cannot be read says so, and offers no Build maps', () => {
        const r = render(
            <BuildQuestion
                facts={factsOf({
                    files: { ...questionPlugin().files, problem: 'The record is damaged' },
                })}
                api={api()}
                memory={memory()}
                mayChange
            />,
        );
        expect(r.container.textContent).toContain('The record is damaged');
        expect(r.button('Build maps')).toBeUndefined();
    });

    it('FIRSTRUN-15: files not found are said in the core’s words with nothing from the plugin, and offer no build', () => {
        const facts = factsOf({ games: [questionGame({ sources: [] })] });
        expect(facts.kind).toBe('not-found');
        const r = render(<BuildQuestion facts={facts} api={api()} memory={memory()} mayChange />);
        expect(r.container.textContent).toContain(FILES_NOT_FOUND);
        expect(r.button('Build maps')).toBeUndefined();
    });
});

describe('after Not now (FIRSTRUN-12)', () => {
    it('FIRSTRUN-12: the empty Map’s own Build maps asks the build’s own question, forgets the Not now, and builds when allowed', async () => {
        const a = api();
        const m = memory();
        const facts = factsOf();
        if (facts.kind !== 'ask') throw new Error('not asked');
        const r = render(
            <MayChange.Provider value>
                <MapsOwnButton facts={facts} api={a} memory={m} />
            </MayChange.Provider>,
        );
        r.click(r.button('Build maps'));
        expect(r.button('Allow and build')).toBeDefined();
        r.click(r.button('Allow and build'));
        await settle();
        expect(m.set).toHaveBeenCalledWith('oot', 'soh', false);
        expect(a.acceptFiles).toHaveBeenCalledOnce();
        expect(a.startJob).toHaveBeenCalledOnce();
    });

    it('FIRSTRUN-12: where the files are allowed and map building is on, Build maps just starts', async () => {
        const a = api();
        const facts = factsOf({
            files: { ...questionPlugin().files, accepted: true },
            features: {
                live: { available: true, on: true },
                assets: { available: true, on: true },
            },
        });
        if (facts.kind !== 'ask') throw new Error('not asked');
        const r = render(<MapsOwnButton facts={facts} api={a} memory={memory()} />);
        r.click(r.button('Build maps'));
        await settle();
        expect(a.startJob).toHaveBeenCalledOnce();
        expect(a.acceptFiles).not.toHaveBeenCalled();
    });

    it('FIRSTRUN-12: Settings says the Not now and can ask again, for a screen that may change plugins only', async () => {
        const calls: string[] = [];
        vi.stubGlobal(
            'fetch',
            vi.fn((_url: string, init?: RequestInit) => {
                calls.push(init?.method ?? 'GET');
                const declined =
                    init?.method === 'POST' ? [] : [{ gameId: 'oot', pluginId: 'soh' }];
                return Promise.resolve(Response.json({ declined }));
            }),
        );
        const r = render(
            <MayChange.Provider value>
                <AskAgain gameId="oot" pluginId="soh" />
            </MayChange.Provider>,
        );
        await settle();
        expect(r.container.textContent).toContain('You chose Not now');
        r.click(r.button('Ask again'));
        await settle();
        expect(calls).toEqual(['GET', 'POST']);
        expect(r.container.textContent).toBe('');
        const other = render(<AskAgain gameId="oot" pluginId="soh" />);
        await settle();
        expect(other.container.textContent).toBe('');
    });
});

describe('where the shell shows it (FIRSTRUN-10, 11, 12)', () => {
    const stubPc = (declined: Array<{ gameId: string; pluginId: string }> = []) =>
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string) =>
                Promise.resolve(
                    Response.json(
                        url === '/api/build-question'
                            ? { declined }
                            : questionData(questionPlugin()),
                    ),
                ),
            ),
        );
    const slot = (over: { consent?: ConsentState | null; gameState?: object | null } = {}) => (
        <BuildQuestionSlot
            m={
                {
                    gameId: 'oot',
                    gameState: over.gameState === undefined ? {} : over.gameState,
                    pack: { buildsAssets: true },
                    live: { consent: over.consent ?? null },
                } as unknown as Parameters<typeof BuildQuestionSlot>[0]['m']
            }
            mayChange
            streaming
        />
    );

    it('FIRSTRUN-10: a game being read with no maps is asked, over the page', async () => {
        stubPc();
        const r = render(slot());
        await settle();
        expect(r.container.querySelector('[role="dialog"].build-question h2')?.textContent).toBe(
            'Build the maps for Ocarina of Time?',
        );
    });

    it('FIRSTRUN-11: while the read question for the game is open it is not asked, and once answered it is', async () => {
        stubPc();
        const open = consentState({ prompts: [prompt({ game: { id: 'oot', name: 'x' } })] });
        const r = render(slot({ consent: open }));
        await settle();
        expect(r.container.querySelector('.build-question')).toBeNull();
        r.rerender(slot({ consent: consentState() }));
        await settle();
        expect(r.container.querySelector('.build-question')).not.toBeNull();
    });

    it('FIRSTRUN-12: after Not now, kept by the PC, it is not asked again by itself', async () => {
        stubPc([{ gameId: 'oot', pluginId: 'soh' }]);
        const r = render(slot());
        await settle();
        expect(r.container.querySelector('.build-question')).toBeNull();
    });

    it('FIRSTRUN-11: before any state arrives for the game it is not asked', async () => {
        stubPc();
        const r = render(slot({ gameState: null }));
        await settle();
        expect(r.container.querySelector('.build-question')).toBeNull();
    });
});
