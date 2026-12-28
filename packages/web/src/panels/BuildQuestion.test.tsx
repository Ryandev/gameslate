import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { questionData, questionGame, questionPlugin } from '../testing/buildQuestion.js';
import { render } from '../testing/render.js';
import { QUIET_MS } from '../hooks/useQuietAfter.js';
import { BUILD_LEAVES, BuildQuestion } from './BuildQuestion.js';
import { MapsOwnButton } from './MapsOwnButton.js';
import { MapQuestionNote } from './MapQuestionNote.js';
import { AskAgain } from './AskAgain.js';
import { MayChange } from './PluginFiles.js';
import {
    ANSWER_ELSEWHERE,
    BUILD_MEANWHILE,
    FILES_NOT_FOUND,
    foundFirst,
    questionFor,
    type BuildQuestionFacts,
} from './buildQuestionRules.js';

/* "Build the maps for <game>?" on the page (FIRSTRUN-10 to 15). */

afterEach(() => {
    vi.useRealTimers();
});
const settle = () => act(async () => new Promise(resolve => setTimeout(resolve, 0)));
/* past the quiet time after a question appears, where the clock is faked */
const pastQuiet = () =>
    act(() => {
        vi.advanceTimersByTime(QUIET_MS + 1);
    });
const dialog = () => document.body.querySelector('[role="dialog"]');
const press = (name: string) => {
    const b = [...document.body.querySelectorAll('button')].find(x => x.textContent === name);
    if (!b) throw new Error(`no ${name} button`);
    act(() => b.click());
};
const button = (name: string) =>
    [...document.body.querySelectorAll('button')].find(x => x.textContent === name);

const factsOf = (over = {}, ignoreNo = false): BuildQuestionFacts => {
    const found = questionFor({
        data: questionData(questionPlugin(over)),
        gameId: 'oot',
        reading: true,
        consent: null,
        ignoreNo,
    });
    if (found === null) throw new Error('the question is not asked');
    return found;
};
const askOf = (over = {}, ignoreNo = false) => {
    const f = factsOf(over, ignoreNo);
    if (f.kind !== 'ask') throw new Error('not an ask');
    return f;
};
const api = () => ({
    acceptFiles: vi.fn(async () => {}),
    enableMaps: vi.fn(async () => {}),
    startJob: vi.fn(async () => {}),
    buildAnswer: vi.fn(async () => {}),
    answerFolder: vi.fn(async () => {}),
    listPlugins: vi.fn(() => Promise.resolve(questionData())),
});
const start = (ui: React.ReactElement) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const r = render(ui);
    pastQuiet();
    return r;
};

/* the running game's own folder, as the PC offers it (GAMEDIR-07): a game whose folders hold nothing */
const FOUND = {
    id: 'offer-1',
    folder: '~/Apps/soh',
    lines: [{ folder: '~/Apps/soh', files: 'the .o2r file' }],
};
const foundFacts = (found = FOUND, files = questionPlugin().files) => {
    const plugin = questionPlugin({
        files,
        games: [
            questionGame({
                sources: [],
                found,
                build: { folder: null, missing: false, declined: false, ended: null },
            }),
        ],
    });
    const f = questionFor({
        data: questionData(plugin),
        gameId: 'oot',
        reading: true,
        consent: null,
    });
    if (f?.kind !== 'ask') throw new Error('not asked');
    return f;
};

describe("the running game's own folder (FIRSTRUN-90, 91, 93)", () => {
    it('FIRSTRUN-90: names the folder as text in an element of its own, with the line of the files its yes allows', () => {
        const odd = {
            ...FOUND,
            folder: '<b>Apps</b>',
            lines: [{ folder: '<b>Apps</b>', files: 'x' }],
        };
        start(<BuildQuestion facts={foundFacts(odd)} api={api()} />);
        const named = [...document.body.querySelectorAll('.connect-line .plugin-files-folder')];
        expect(named.map(e => e.textContent)).toEqual(['<b>Apps</b>']);
        expect(document.body.querySelector('.plugin-files b')).toBeNull();
        /* GAMEDIR-31's words: the folder may come from the plugin's data variable, not from where the
         * game runs, so it is never said to be running from it (FIRSTRUN-90) */
        expect(document.body.textContent).toContain('Found a folder for');
        expect(document.body.textContent).not.toContain('running from');
        expect(button('Build maps')).toBeDefined();
        expect(button('Not now')).toBeDefined();
    });

    it('FIRSTRUN-91: one press agrees to the folder by the offer id, then builds from the name the PC gives it', async () => {
        const a = api();
        a.listPlugins.mockResolvedValue(
            questionData(
                questionPlugin({
                    games: [
                        questionGame({
                            sources: [
                                {
                                    label: 'x',
                                    folder: '@a1b2',
                                    shown: '~/Apps/soh',
                                    blocked: false,
                                },
                            ],
                        }),
                    ],
                }),
            ),
        );
        start(<BuildQuestion facts={foundFacts()} api={a} />);
        press('Build maps');
        await act(async () => {});
        expect(a.answerFolder).toHaveBeenCalledWith('oot', 'offer-1', true);
        expect(a.startJob).toHaveBeenCalledWith('oot', '@a1b2');
        expect(
            JSON.stringify([...a.startJob.mock.calls, ...a.answerFolder.mock.calls]),
        ).not.toContain('Apps');
    });

    it('FIRSTRUN-91: a refused yes to the folder is said in the question, and nothing else is asked of the PC', async () => {
        const a = api();
        a.answerFolder.mockRejectedValue(new Error('that folder is no longer the one offered'));
        start(<BuildQuestion facts={foundFacts()} api={a} />);
        press('Build maps');
        await act(async () => {});
        expect(document.body.querySelector('[role="alert"]')?.textContent).toContain(
            'no longer the one offered',
        );
        expect(a.acceptFiles).not.toHaveBeenCalled();
        expect(a.startJob).not.toHaveBeenCalled();
    });

    it('FIRSTRUN-93: the lines of folders not on this PC sit under one closed line that opens to them, none dropped', () => {
        const lines = [
            { folder: '~/Games/mm', files: 'the .o2r file' },
            { folder: '~/Downloads', files: 'every .zip file' },
        ];
        start(
            <BuildQuestion
                facts={foundFacts(FOUND, {
                    ...questionPlugin().files,
                    lines,
                    notHere: ['~/Games/mm', '~/Downloads'],
                })}
                api={api()}
            />,
        );
        const more = document.body.querySelector('details');
        expect(more?.open).toBe(false);
        expect(more?.querySelector('summary')?.textContent).toBe(
            '2 more folders it looks in, none found on this PC; allowed too if they appear later',
        );
        const all = [...document.body.querySelectorAll('.plugin-files-folder')].map(
            e => e.textContent,
        );
        expect(all).toEqual(['~/Apps/soh', '~/Apps/soh', '~/Games/mm', '~/Downloads']);
        const inside = [...(more?.querySelectorAll('.plugin-files-folder') ?? [])];
        expect(inside.map(e => e.textContent)).toEqual(['~/Games/mm', '~/Downloads']);
        expect(button('Build maps')).toBeDefined();
    });

    it('FIRSTRUN-94: a plugin that names eleven folders, one of them here, draws one line open, the ten under the closed line', () => {
        const names = Array.from({ length: 11 }, (_, i) => `~/Games/place-${i}`);
        const lines = names.map(folder => ({ folder, files: 'the .o2r file' }));
        const [here] = names;
        const plugin = questionPlugin({
            files: { ...questionPlugin().files, lines, notHere: names.slice(1) },
            games: [
                questionGame({ sources: [{ label: 'x', folder: here ?? '', blocked: false }] }),
            ],
        });
        const f = questionFor({
            data: questionData(plugin),
            gameId: 'oot',
            reading: true,
            consent: null,
        });
        if (f?.kind !== 'ask') throw new Error('not asked');
        start(<BuildQuestion facts={f} api={api()} />);
        const open = [...document.body.querySelectorAll('.plugin-files-folder')].filter(
            e => e.closest('details') === null,
        );
        expect(open.map(e => e.textContent)).toEqual([here]);
        expect(document.body.querySelector('summary')?.textContent).toBe(
            '10 more folders it looks in, none found on this PC; allowed too if they appear later',
        );
        expect(button('Build maps')).toBeDefined();
    });

    it('FIRSTRUN-93: no closed line where every folder is on this PC', () => {
        start(<BuildQuestion facts={askOf()} api={api()} />);
        expect(document.body.querySelector('details')).toBeNull();
    });

    it('FIRSTRUN-90: the Map’s own button asks with the folder’s line too, before it agrees to anything', () => {
        const f = foundFacts();
        const a = api();
        const r = render(<MapsOwnButton facts={f} api={a} />);
        r.click(r.button('Build maps'));
        expect(r.container.textContent).toContain('~/Apps/soh');
        expect(a.answerFolder).not.toHaveBeenCalled();
    });
});

describe('the question', () => {
    it('FIRSTRUN-10: names the game as text, lists the files in the core’s words, says the time in fixed words, and offers Build maps and Not now', () => {
        const odd = questionPlugin({ games: [questionGame({ title: '<b>Odd</b> Game' })] });
        start(<BuildQuestion facts={askOf(odd)} api={api()} />);
        expect(document.body.querySelector('h2')?.textContent).toBe(
            'Build the maps for <b>Odd</b> Game?',
        );
        expect(document.body.querySelector('h2 b')).toBeNull();
        expect(document.body.textContent).toContain('the .o2r file');
        expect(document.body.textContent).toContain(BUILD_MEANWHILE);
        expect(button('Build maps')).toBeDefined();
        expect(button('Not now')).toBeDefined();
    });

    it('FIRSTRUN-26: says no number of minutes, only that you can play meanwhile and each map shows once built', () => {
        expect(BUILD_MEANWHILE).toBe(
            "You can play meanwhile: each map shows as soon as it's built.",
        );
        start(<BuildQuestion facts={askOf()} api={api()} />);
        expect(document.body.textContent).toContain(BUILD_MEANWHILE);
        expect(document.body.textContent).not.toMatch(/minutes|hour|comes first/);
    });

    it('FIRSTRUN-26: the folder the game was found in is on top of the list', () => {
        const lines = [
            { folder: '~/Downloads', files: 'the .o2r file' },
            { folder: '~/Games/oot', files: 'the .o2r file' },
        ];
        start(
            <BuildQuestion
                facts={askOf({ files: { ...questionPlugin().files, lines } })}
                api={api()}
            />,
        );
        const folders = [...document.body.querySelectorAll('.plugin-files-folder')].map(
            e => e.textContent,
        );
        expect(folders).toEqual(['~/Games/oot', '~/Downloads']);
    });

    it('FIRSTRUN-26: a subfolder of a listed folder, and a trailing slash on either, still put that line on top', () => {
        const lines = [
            { folder: '~/Downloads/', files: 'a' },
            { folder: '~/Games/oot/', files: 'b' },
            { folder: '~/Games', files: 'c' },
        ];
        expect(foundFirst(lines, '~/Games/oot/roms/').map(l => l.folder)).toEqual([
            '~/Games/oot/',
            '~/Games',
            '~/Downloads/',
        ]);
        expect(foundFirst(lines, '~/Downloads')[0]?.folder).toBe('~/Downloads/');
        expect(foundFirst(lines, '~/Gamesx')).toEqual(lines);
    });

    it('FIRSTRUN-14: what a yes leaves behind is said plainly: the files stay allowed, map building stays on, and any of the plugin’s games with none may build by itself', () => {
        start(<BuildQuestion facts={askOf()} api={api()} />);
        expect(document.body.textContent).toContain(BUILD_LEAVES);
        expect(BUILD_LEAVES).toMatch(/stay allowed.*map building stays on.*any of its games/);
    });

    it('FIRSTRUN-10: it is a dialog that scrolls as the share sheet does, holds the rest of the page inert, and takes the focus', () => {
        start(<BuildQuestion facts={askOf()} api={api()} />);
        const d = dialog();
        expect(d?.getAttribute('aria-modal')).toBe('true');
        expect(d?.getAttribute('aria-labelledby')).toBe(d?.querySelector('h2')?.id);
        expect(d?.classList.contains('settings-modal')).toBe(true);
        expect(document.activeElement).toBe(d);
    });

    it('FIRSTRUN-10: Build maps presses the three steps with the files shown, and a refusal at a step is said in the PC’s words', async () => {
        const a = api();
        a.enableMaps.mockRejectedValueOnce(new Error('switch refused'));
        const off = {
            features: {
                live: { available: true, on: true },
                assets: { available: true, on: false },
            },
        };
        /* off: the question itself is not asked then, but a press is shown only what was asked */
        start(<BuildQuestion facts={{ ...askOf(), plugin: questionPlugin(off) }} api={a} />);
        press('Build maps');
        await act(async () => {});
        expect(document.body.querySelector('[role="alert"]')?.textContent).toBe('switch refused');
        expect(a.acceptFiles).toHaveBeenCalledOnce();
        expect(a.startJob).not.toHaveBeenCalled();
        press('Build maps');
        await act(async () => {});
        expect(a.startJob).toHaveBeenCalledWith('oot', '~/Games/oot');
    });

    it('FIRSTRUN-12: Not now is kept by the PC for that game and plugin', async () => {
        const a = api();
        start(<BuildQuestion facts={askOf()} api={a} />);
        press('Not now');
        await act(async () => {});
        expect(a.buildAnswer).toHaveBeenCalledWith('oot', 'soh', true);
    });

    it('FIRSTRUN-12: a Not now the PC could not keep says so and can be put away for now, so the pop-up is not stuck', async () => {
        const a = api();
        a.buildAnswer.mockRejectedValueOnce(new Error("GameSlate couldn't save that"));
        const away = vi.fn();
        start(<BuildQuestion facts={askOf()} api={a} onAway={away} />);
        press('Not now');
        await act(async () => {});
        expect(document.body.querySelector('[role="alert"]')?.textContent).toBe(
            "GameSlate couldn't save that",
        );
        /* the slot, which the shell reads, is told: it puts the question away */
        press('Close');
        expect(away).toHaveBeenCalledTimes(1);
    });

    it('FIRSTRUN-10: no answer is taken in the first 600 ms, and the buttons are not the same ones when the game, plugin or files change', () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const a = api();
        const r = render(<BuildQuestion facts={askOf()} api={a} />);
        expect(button('Build maps')?.disabled).toBe(true);
        expect(button('Not now')?.disabled).toBe(true);
        pastQuiet();
        expect(button('Build maps')?.disabled).toBe(false);
        const first = button('Build maps');
        /* the lines change: a new question, so its buttons wait again and are new elements */
        const changed = askOf({
            files: {
                ...questionPlugin().files,
                grants: [{ folder: '~/Games/oot', pattern: '*.sav' }],
            },
        });
        r.rerender(<BuildQuestion facts={changed} api={a} />);
        expect(button('Build maps')).not.toBe(first);
        expect(button('Build maps')?.disabled).toBe(true);
        pastQuiet();
        expect(button('Build maps')?.disabled).toBe(false);
        /* another game of the plugin: the same */
        const base = askOf();
        r.rerender(<BuildQuestion facts={{ ...base, game: { ...base.game, id: 'mm' } }} api={a} />);
        expect(button('Build maps')?.disabled).toBe(true);
    });

    it('FIRSTRUN-07: a record of what was allowed that cannot be read says so, and offers no Build maps', () => {
        start(
            <BuildQuestion
                facts={askOf({
                    files: { ...questionPlugin().files, problem: 'The record is damaged' },
                })}
                api={api()}
            />,
        );
        expect(document.body.textContent).toContain('The record is damaged');
        expect(button('Build maps')).toBeUndefined();
    });
});

describe('what the Map says in words, never a pop-up (FIRSTRUN-13, 15)', () => {
    const notFound = () =>
        factsOf({
            games: [
                questionGame({
                    sources: [],
                    build: { folder: null, missing: true, declined: false, ended: null },
                }),
            ],
        });

    it('FIRSTRUN-15: files not found are said in the core’s words with nothing from the plugin, with a way to Settings, and no Not now', () => {
        const opened: string[] = [];
        const facts = notFound();
        expect(facts.kind).toBe('not-found');
        const r = render(<MapQuestionNote said={facts} onOpenGame={id => opened.push(id)} />);
        expect(r.container.textContent).toContain(FILES_NOT_FOUND);
        expect(r.button('Not now')).toBeUndefined();
        expect(r.button('Build maps')).toBeUndefined();
        expect(r.container.querySelector('[role="dialog"], .settings-backdrop')).toBeNull();
        r.click(r.button("Open the game's page in Settings"));
        expect(opened).toEqual(['oot']);
    });

    it('FIRSTRUN-13: a screen that may not change plugins is told where to answer, in one line', () => {
        const r = render(<MapQuestionNote said={factsOf()} onOpenGame={() => {}} />);
        expect(r.container.textContent).toContain('Build the maps for Ocarina of Time?');
        expect(r.container.textContent).toContain(ANSWER_ELSEWHERE);
        expect(r.container.querySelector('button')).toBeNull();
    });
});

describe('after Not now (FIRSTRUN-12)', () => {
    it('FIRSTRUN-12: the empty Map’s own Build maps asks the build’s own question, builds, and only then forgets the Not now', async () => {
        const a = api();
        const facts = askOf(
            {
                games: [
                    questionGame({
                        build: {
                            folder: '~/Games/oot',
                            missing: false,
                            declined: true,
                            ended: null,
                        },
                    }),
                ],
            },
            true,
        );
        const r = render(
            <MayChange.Provider value>
                <MapsOwnButton facts={facts} api={a} />
            </MayChange.Provider>,
        );
        r.click(r.button('Build maps'));
        expect(r.button('Allow and build')).toBeDefined();
        r.click(r.button('Allow and build'));
        await settle();
        expect(a.acceptFiles).toHaveBeenCalledOnce();
        expect(a.startJob).toHaveBeenCalledOnce();
        expect(a.buildAnswer).toHaveBeenCalledWith('oot', 'soh', false);
    });

    it('FIRSTRUN-12: a refused start keeps the Not now', async () => {
        const a = api();
        a.startJob.mockRejectedValueOnce(new Error('no room'));
        const facts = askOf(
            {
                games: [
                    questionGame({
                        build: {
                            folder: '~/Games/oot',
                            missing: false,
                            declined: true,
                            ended: null,
                        },
                    }),
                ],
            },
            true,
        );
        const r = render(
            <MayChange.Provider value>
                <MapsOwnButton facts={facts} api={a} />
            </MayChange.Provider>,
        );
        r.click(r.button('Build maps'));
        r.click(r.button('Allow and build'));
        await settle();
        expect(a.buildAnswer).not.toHaveBeenCalled();
    });

    it('FIRSTRUN-12: where the files are allowed and map building is on, Build maps just starts', async () => {
        const a = api();
        const facts = askOf({ files: { ...questionPlugin().files, accepted: true } }, true);
        const r = render(<MapsOwnButton facts={facts} api={a} />);
        r.click(r.button('Build maps'));
        await settle();
        expect(a.startJob).toHaveBeenCalledOnce();
        expect(a.acceptFiles).not.toHaveBeenCalled();
        expect(a.buildAnswer).not.toHaveBeenCalled();
    });

    it('FIRSTRUN-12: Settings says the Not now as the PC lists it and can ask again, for a screen that may change plugins only', async () => {
        const a = { buildAnswer: vi.fn(async () => {}) };
        const r = render(
            <MayChange.Provider value>
                <AskAgain gameId="oot" pluginId="soh" declined api={a} />
            </MayChange.Provider>,
        );
        expect(r.container.textContent).toContain('You chose Not now');
        r.click(r.button('Ask again'));
        await settle();
        expect(a.buildAnswer).toHaveBeenCalledWith('oot', 'soh', false);
        const other = render(<AskAgain gameId="oot" pluginId="soh" declined api={a} />);
        expect(other.container.textContent).toBe('');
        const fresh = render(
            <MayChange.Provider value>
                <AskAgain gameId="oot" pluginId="soh" declined={false} api={a} />
            </MayChange.Provider>,
        );
        expect(fresh.container.textContent).toBe('');
    });
});
