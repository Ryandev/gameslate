import type {
    GameState,
    MapLandmark,
    SpoilerLevel,
    Walkthrough as WalkthroughData,
} from '@mabelguide/sdk';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { describe, expect, it } from 'vitest';
import type { GuideContext } from '../prompt/guide-context.js';
import { pin, state } from '../testing/fixtures.js';
import { render, spokenText } from '../testing/render.js';
import { orderChapters, Walkthrough } from './Walkthrough.js';

const walkthrough: WalkthroughData = {
    chapters: [
        {
            id: 'forest',
            title: 'Kokiri Forest',
            steps: [
                {
                    id: 'sword',
                    title: 'Get the sword',
                    text: 'Crawl through.',
                    done: { has: 'sword' },
                },
            ],
        },
        {
            id: 'deku',
            title: 'Inside the Deku Tree',
            locationId: 'deku_tree',
            steps: [
                {
                    id: 'slingshot',
                    title: 'Find the Slingshot',
                    text: 'It is in a chest upstairs.',
                    done: { has: 'slingshot' },
                    needs: ['sword'],
                    pinId: 'chest_1',
                },
                { id: 'gohma', title: 'Beat Gohma', text: 'Go down.', done: { flag: 'gohma' } },
            ],
        },
    ],
};

function guide(over: Partial<GuideContext> = {}, routed: MapLandmark[] = [], asked: string[] = []) {
    const g: GuideContext = {
        iconFor: () => null,
        iconSrc: () => null,
        itemLabel: id => id,
        pinHere: () => null,
        routeTo: lm => routed.push(lm),
        locationName: () => 'Inside the Deku Tree',
        isHere: () => false,
        ask: p => asked.push(p),
        keyNames: [],
        ...over,
    };
    return g;
}

/* the Hint tap exists at "Only what I've found" only (SPOILERS-54): the tests of it draw there */
function renderWalkthrough(s: GameState, g: GuideContext, level: SpoilerLevel = 'found') {
    return render(
        underSpoilers(
            <Walkthrough
                walkthrough={walkthrough}
                state={s}
                ctx={{}}
                guide={g}
                shuffling="plain"
            />,
            scopeAt(level, { state: s }),
        ),
    );
}

const midway = state({ inventory: ['sword'], flags: { gohma: false } });

describe('Walkthrough', () => {
    it('SPOILERS-10, SPOILERS-54: at the first two levels a step after the next one is a "?" until revealed, at Everything it is named', () => {
        const at = (level: SpoilerLevel, reveals: string[] = []) =>
            render(
                underSpoilers(
                    <Walkthrough
                        walkthrough={walkthrough}
                        state={midway}
                        ctx={{}}
                        guide={guide()}
                        shuffling="plain"
                    />,
                    scopeAt(level, { state: midway, reveals }),
                ),
            );
        /* the slingshot is next (reached); Gohma comes after it */
        for (const level of ['found', 'left'] as const) {
            const r = at(level);
            expect(r.text()).toContain('Find the Slingshot');
            expect(r.text()).not.toContain('Beat Gohma');
            expect(r.container.querySelector('[data-unseen="step:gohma"]')).not.toBeNull();
        }
        expect(at('all').text()).toContain('Beat Gohma');
        expect(at('left', ['step:gohma']).text()).toContain('Beat Gohma');
    });

    it('SPOILERS-54: a step the pack reveals is named at the middle level before it is reached', () => {
        const veiled: WalkthroughData = {
            chapters: walkthrough.chapters.map(c => ({
                ...c,
                steps: c.steps.map(st =>
                    st.id === 'gohma' ? { ...st, revealWhen: { flag: 'met_gohma' } } : st,
                ),
            })),
        };
        const named = (met: boolean) => {
            const s = state({ inventory: ['sword'], flags: { gohma: false, met_gohma: met } });
            return render(
                underSpoilers(
                    <Walkthrough
                        walkthrough={veiled}
                        state={s}
                        ctx={{}}
                        guide={guide()}
                        shuffling="plain"
                    />,
                    scopeAt('left', { state: s }),
                ),
            ).text();
        };
        expect(named(false)).not.toContain('Beat Gohma');
        expect(named(true)).toContain('Beat Gohma');
    });

    it('MISSIONS-03, SPOILERS-54: names the first step not done; its directions are behind the Hint tap at the first level only', () => {
        const r = renderWalkthrough(midway, guide());
        expect(r.container.querySelector('.guide-next-kicker')?.textContent).toBe('Next');
        expect(r.container.querySelector('.guide-next-title')?.textContent).toBe(
            'Find the Slingshot',
        );
        expect(r.text()).not.toContain('It is in a chest upstairs.');
        r.click(r.button('Hint'));
        expect(r.text()).toContain('Find the Slingshot');
        expect(r.text()).toContain('It is in a chest upstairs.');
    });

    describe('SPOILERS-77: Show how at "Where to go next"', () => {
        const drawn = (
            level: SpoilerLevel,
            reveals: string[] = [],
            onReveal = (_k: string) => {},
        ) =>
            render(
                underSpoilers(
                    <Walkthrough
                        walkthrough={walkthrough}
                        state={midway}
                        ctx={{}}
                        guide={guide()}
                        shuffling="plain"
                    />,
                    scopeAt(level, { state: midway, reveals }),
                    onReveal,
                ),
            );
        const next = (r: ReturnType<typeof drawn>) => r.container.querySelector('.guide-next');

        it('SPOILERS-77: the card shows the title, what it needs and Show on map; the directions wait', () => {
            const r = drawn('left');
            expect(next(r)?.querySelector('.guide-next-title')?.textContent).toBe(
                'Find the Slingshot',
            );
            expect(next(r)?.textContent).not.toContain('It is in a chest upstairs.');
            expect(next(r)?.querySelector('.guide-step-text')).toBeNull();
            expect(next(r)?.textContent).toContain('sword');
            expect(r.button('Show how')).toBeDefined();
            expect(r.button('Hint')).toBeUndefined();
        });

        it('SPOILERS-77, SPOILERS-78: Show how asks for its own reveal key, for that step', () => {
            const heard: string[] = [];
            const r = drawn('left', [], k => heard.push(k));
            r.click(r.button('Show how'));
            expect(heard).toEqual(['how:slingshot']);
        });

        it('SPOILERS-78: once remembered the directions are open, with no button', () => {
            const r = drawn('left', ['how:slingshot']);
            expect(next(r)?.querySelector('.guide-step-text')?.textContent).toBe(
                'It is in a chest upstairs.',
            );
            expect(r.button('Show how')).toBeUndefined();
        });

        it("SPOILERS-78: another step's Show how does not open this one", () => {
            expect(
                next(drawn('left', ['how:gohma']))?.querySelector('.guide-step-text'),
            ).toBeNull();
        });

        /* the slingshot step has no area of its own: its chapter's (deku_tree) is the place */
        const placed = (over: { visited?: string[]; here?: string; level?: SpoilerLevel }) =>
            next(
                render(
                    underSpoilers(
                        <Walkthrough
                            walkthrough={walkthrough}
                            state={midway}
                            ctx={{}}
                            guide={guide({
                                locationName: id =>
                                    id === 'deku_tree' ? 'Deku Hollow' : undefined,
                            })}
                            shuffling="plain"
                        />,
                        scopeAt(over.level ?? 'left', {
                            state: midway,
                            visited: over.visited ?? [],
                            ...('here' in over ? { here: over.here } : {}),
                        }),
                    ),
                ),
            );

        it('SPOILERS-77: the closed card names the place when its area is visited', () => {
            const card = placed({ visited: ['deku_tree'] });
            expect(card?.querySelector('.guide-next-place')?.textContent).toBe('Deku Hollow');
            expect(card?.querySelector('.guide-step-text')).toBeNull();
        });

        it('SPOILERS-77: the card names the place where the player stands, visited or not', () => {
            expect(
                placed({ here: 'deku_tree' })?.querySelector('.guide-next-place')?.textContent,
            ).toBe('Deku Hollow');
        });

        it('SPOILERS-77: the card does not name a place not visited', () => {
            expect(placed({ visited: ['forest'] })?.querySelector('.guide-next-place')).toBeNull();
            expect(placed({})?.querySelector('.guide-next-place')).toBeNull();
        });

        it('SPOILERS-55: "Only what I\'ve found" keeps its card as it was, with no place line', () => {
            expect(
                placed({ level: 'found', visited: ['deku_tree'] })?.querySelector(
                    '.guide-next-place',
                ),
            ).toBeNull();
        });

        it('SPOILERS-80: the first level keeps Hint, and Everything shows them at once', () => {
            const first = drawn('found');
            expect(first.button('Hint')).toBeDefined();
            expect(first.button('Show how')).toBeUndefined();
            expect(next(first)?.querySelector('.guide-step-text')).toBeNull();
            const all = drawn('all');
            expect(next(all)?.querySelector('.guide-step-text')?.textContent).toBe(
                'It is in a chest upstairs.',
            );
            expect(all.button('Show how')).toBeUndefined();
        });

        it("SPOILERS-81: the step's Ask, which carries the directions, waits for them too", () => {
            const asked: string[] = [];
            const withAsk = (reveals: string[]) =>
                render(
                    underSpoilers(
                        <Walkthrough
                            walkthrough={walkthrough}
                            state={midway}
                            ctx={{}}
                            guide={guide({}, [], asked)}
                            shuffling="plain"
                        />,
                        scopeAt('left', { state: midway, reveals }),
                    ),
                );
            expect(withAsk([]).text()).not.toContain('Ask about this');
            expect(withAsk(['how:slingshot']).text()).toContain('Ask about this');
        });
    });

    it("picks out the catalogue's item names in the next step's title", () => {
        const r = renderWalkthrough(midway, guide({ keyNames: ['Slingshot', 'Bombs'] }));
        const names = [...r.container.querySelectorAll('.guide-next-title .key-name')];
        expect(names.map(e => e.textContent)).toEqual(['Slingshot']);
        expect(r.container.querySelector('.guide-next-title')?.textContent).toBe(
            'Find the Slingshot',
        );
    });

    it('lists the current chapter above the ones behind it', () => {
        const r = renderWalkthrough(midway, guide());
        const titles = [...r.container.querySelectorAll('.ref-acc-title')].map(e => e.textContent);
        expect(titles).toEqual(['Inside the Deku Tree', 'Kokiri Forest']);
    });

    it("MISSIONS-07: says when the next step is one the game doesn't record", () => {
        const end = state({ inventory: ['sword', 'slingshot'], flags: { gohma: true } });
        const finale: WalkthroughData = {
            chapters: [
                ...walkthrough.chapters,
                {
                    id: 'castle',
                    title: 'The castle',
                    steps: [{ id: 'ganon', title: 'Beat Ganon', text: 'Hit the tail.' }],
                },
            ],
        };
        const r = render(
            underSpoilers(
                <Walkthrough
                    walkthrough={finale}
                    state={end}
                    ctx={{}}
                    guide={guide()}
                    shuffling="plain"
                />,
                scopeAt('found', { state: end }),
            ),
        );
        r.click(r.button('Hint'));
        expect(r.text()).toContain('Beat Ganon');
        expect(r.text()).toContain('doesn’t record this step');
    });

    it('MISSIONS-04: opens the chapter the player is in, first, and counts its tracked steps', () => {
        const r = renderWalkthrough(midway, guide(), 'all');
        /* its place says it: first and open, so no "you are here" badge */
        expect(r.text()).not.toContain('You are here');
        const first = r.container.querySelector('.guide-chapter');
        expect(first?.querySelector('.ref-acc-title')?.textContent).toBe('Inside the Deku Tree');
        expect(first?.classList.contains('is-open')).toBe(true);
        expect(r.text()).toContain('0/2');
        expect(r.text()).toContain('Beat Gohma');
    });

    it('MISSIONS-02: opens and closes a chapter on a tap of its heading', () => {
        const r = renderWalkthrough(midway, guide());
        const chapter = () => r.container.querySelector('.guide-chapter');
        const head = () => chapter()?.querySelector<HTMLElement>('.ref-acc-head') ?? undefined;
        r.click(head());
        expect(chapter()?.classList.contains('is-open')).toBe(false);
        expect(r.text()).not.toContain('Beat Gohma');
        r.click(head());
        expect(chapter()?.classList.contains('is-open')).toBe(true);
    });

    it('MISSIONS-05: marks each step with a tick once done and an empty ring until then, not words', () => {
        const marks = (s: GameState) =>
            [
                ...renderWalkthrough(s, guide(), 'all').container.querySelectorAll(
                    '.guide-step .guide-mark',
                ),
            ].map(m => m.getAttribute('aria-label'));
        expect(marks(midway)).toEqual(['To do', 'To do']);
        expect(
            marks(state({ inventory: ['sword', 'slingshot'], flags: { gohma: false } })),
        ).toEqual(['Done', 'To do']);
    });

    it('routes to a step pin on this map', () => {
        const routed: MapLandmark[] = [];
        const chest = pin('chest_1');
        const r = renderWalkthrough(midway, guide({ pinHere: () => chest }, routed));
        r.click(r.button('Hint'));
        r.click(r.button(/Show on map/));
        expect(routed).toEqual([chest]);
    });

    it("names the area when the step's pin is on another map", () => {
        const r = renderWalkthrough(midway, guide());
        r.click(r.button('Hint'));
        expect(r.button(/Show on map/)).toBeUndefined();
        expect(r.text()).toContain('On the map in Inside the Deku Tree');
    });

    it('ITEMS-75: a step whose pin is on another area the player may open has a "Show on map" button, not the grey text', () => {
        const opened: string[] = [];
        const r = renderWalkthrough(
            midway,
            guide({ otherArea: (pinId, loc) => () => opened.push(`${loc}:${pinId}`) }),
        );
        r.click(r.button('Hint'));
        expect(r.text()).not.toContain('On the map in');
        r.click(r.button(/Show on map/));
        expect(opened).toEqual(['deku_tree:chest_1']);
    });

    it('ITEMS-75: an area it may not open keeps the grey text and has no button', () => {
        const r = renderWalkthrough(midway, guide({ otherArea: () => null }));
        r.click(r.button('Hint'));
        expect(r.button(/Show on map/)).toBeUndefined();
        expect(r.text()).toContain('On the map in Inside the Deku Tree');
    });

    it("names no area when the player is already in it and the pin isn't on the map", () => {
        const r = renderWalkthrough(midway, guide({ isHere: () => true }));
        r.click(r.button('Hint'));
        expect(r.text()).not.toContain('On the map in');
        expect(r.button(/Show on map/)).toBeUndefined();
    });

    it('asks the chat about the step as the guide wrote it', () => {
        const asked: string[] = [];
        const r = renderWalkthrough(midway, guide({}, [], asked));
        r.click(r.button('Hint'));
        r.click(r.button(/Ask about this/));
        expect(asked[0]).toContain('"Find the Slingshot"');
        expect(asked[0]).toContain('It is in a chest upstairs.');
    });

    it('hides the next step again once the player reaches a new one', () => {
        const r = renderWalkthrough(midway, guide());
        r.click(r.button('Hint'));
        expect(r.text()).toContain('It is in a chest upstairs.');
        const next = state({ inventory: ['sword', 'slingshot'], flags: { gohma: false } });
        r.rerender(
            underSpoilers(
                <Walkthrough
                    walkthrough={walkthrough}
                    state={next}
                    ctx={{}}
                    guide={guide()}
                    shuffling="plain"
                />,
                scopeAt('found', { state: next }),
            ),
        );
        expect(r.container.querySelector('.guide-next-kicker')?.textContent).toBe('Next');
        expect(r.button('Hint')).toBeDefined();
        expect(r.text()).not.toContain('Go down.');
    });

    it('ITEMS-04: strikes a need through once the player has it', () => {
        const r = renderWalkthrough(midway, guide());
        r.click(r.button('Hint'));
        expect(r.container.querySelector('.guide-need')?.className).toContain('is-done');
    });

    it.each<['shuffled' | 'unknown', string]>([
        ['shuffled', 'Items are shuffled in this run'],
        ['unknown', 'stays hidden'],
    ])('withholds the steps in a %s run, and says why', (shuffling, says) => {
        const r = render(
            <Walkthrough
                walkthrough={walkthrough}
                state={midway}
                ctx={{}}
                guide={guide()}
                shuffling={shuffling}
            />,
        );
        expect(r.text()).toContain(says);
        expect(r.text()).not.toContain('Inside the Deku Tree');
        expect(r.button('Hint')).toBeUndefined();
    });

    /* fail-loud: an unread flag isn't "not done", so it can't be named as the next step, and it
     * isn't "finished" either (MISSIONS-63, 56) */
    it("MISSIONS-63: doesn't offer a step whose state isn't read as the next one, and doesn't say the guide is finished", () => {
        const r = renderWalkthrough(state({ inventory: ['sword', 'slingshot'] }), guide());
        expect(r.text()).toContain("Can't read your progress yet.");
        expect(r.text()).not.toContain('Every step the game tracks is done.');
        expect(r.text()).not.toContain('Beat Gohma');
    });

    describe('MISSIONS-63, 56: only a step after the furthest one known done counts as unread', () => {
        const withSteps = (
            steps: WalkthroughData['chapters'][number]['steps'],
        ): WalkthroughData => ({
            chapters: [{ id: 'c', title: 'C', steps }],
        });
        const sword = { id: 'a', title: 'A', text: 't', done: { has: 'sword' } };
        /* a flag the plugin never streams: unknown for ever */
        const never = { id: 'b', title: 'B', text: 't', done: { flag: 'never-streamed' } };
        const sling = { id: 'c', title: 'C', text: 't', done: { has: 'slingshot' } };
        const last = { id: 'd', title: 'D', text: 't', done: { flag: 'also-never' } };
        const draw = (w: WalkthroughData) => {
            const s = state({ inventory: ['sword', 'slingshot'] });
            return render(
                underSpoilers(
                    <Walkthrough
                        walkthrough={w}
                        state={s}
                        ctx={{}}
                        guide={guide()}
                        shuffling="plain"
                    />,
                    scopeAt('found', { state: s }),
                ),
            );
        };

        it('(a) an unread step before a later step done never sticks the card: finished is said', () => {
            const r = draw(withSteps([sword, never, sling]));
            expect(r.text()).toContain('Every step the game tracks is done.');
            expect(r.text()).not.toContain("Can't read your progress yet.");
        });

        it('(b) an unread step after the furthest step done says it can’t read, even the last one alone', () => {
            const r = draw(withSteps([sword, never, sling, last]));
            expect(r.text()).toContain("Can't read your progress yet.");
            expect(r.text()).not.toContain('Every step the game tracks is done.');
        });
    });

    it('MISSIONS-64: every step read and done says it is finished', () => {
        const r = renderWalkthrough(
            state({ inventory: ['sword', 'slingshot'], flags: { gohma: true } }),
            guide(),
        );
        expect(r.text()).toContain('Every step the game tracks is done.');
        expect(r.text()).not.toContain("Can't read your progress yet.");
    });

    it('MISSIONS-64: steps with no condition at all are not counted as unread', () => {
        const plain: WalkthroughData = {
            chapters: [
                {
                    id: 'c',
                    title: 'C',
                    steps: [
                        { id: 'a', title: 'A', text: 't', done: { has: 'sword' } },
                        { id: 'b', title: 'B', text: 't' },
                    ],
                },
            ],
        };
        const s = state({ inventory: ['sword'] });
        const r = render(
            underSpoilers(
                <Walkthrough
                    walkthrough={plain}
                    state={s}
                    ctx={{}}
                    guide={guide()}
                    shuffling="plain"
                />,
                scopeAt('found', { state: s }),
            ),
        );
        expect(r.text()).not.toContain("Can't read your progress yet.");
    });
});

describe('MISSIONS-01: orderChapters', () => {
    const ch = (id: string) => ({
        id,
        title: id,
        steps: [{ id: `${id}_s`, title: 's', text: 't' }],
    });
    const story = ['forest', 'deku', 'castle', 'mountain'].map(ch);
    const ids = (o: ReturnType<typeof orderChapters>) => [
        o.recent.map(c => c.id),
        o.ahead.map(c => c.id),
    ];

    it.each<[string, string | undefined, string[][]]>([
        [
            'mid-story: current first, back to the start; later ones after',
            'castle',
            [['castle', 'deku', 'forest'], ['mountain']],
        ],
        [
            'a new game: the first chapter, the rest ahead',
            'forest',
            [['forest'], ['deku', 'castle', 'mountain']],
        ],
        [
            'the last chapter: everything behind it',
            'mountain',
            [['mountain', 'castle', 'deku', 'forest'], []],
        ],
        [
            'nothing open: all of them, newest first',
            undefined,
            [['mountain', 'castle', 'deku', 'forest'], []],
        ],
    ])('%s', (_, current, want) => {
        expect(ids(orderChapters(story, current))).toEqual(want);
    });
});

describe('Walkthrough chapters', () => {
    const story: WalkthroughData = {
        chapters: [
            ...walkthrough.chapters,
            {
                id: 'dodongo',
                title: "Dodongo's Cavern",
                steps: [
                    {
                        id: 'king',
                        title: 'Beat King Dodongo',
                        text: 'Bombs.',
                        done: { flag: 'kd' },
                    },
                ],
            },
        ],
    };
    const show = (
        s: GameState,
        opts: {
            hideFinished?: boolean;
            level?: SpoilerLevel;
            reveals?: string[];
            walkthrough?: WalkthroughData;
        } = {},
    ) =>
        render(
            underSpoilers(
                <Walkthrough
                    walkthrough={opts.walkthrough ?? story}
                    state={s}
                    ctx={{}}
                    guide={guide()}
                    shuffling="plain"
                    hideFinished={opts.hideFinished}
                />,
                scopeAt(opts.level ?? 'all', { state: s, reveals: opts.reveals }),
            ),
        );
    const head = (r: ReturnType<typeof show>, title: string) =>
        [...r.container.querySelectorAll('.guide-chapter')].find(
            c => c.querySelector('.ref-acc-title')?.textContent === title,
        );
    const titles = (r: ReturnType<typeof show>) =>
        [...r.container.querySelectorAll('.guide-chapter .ref-acc-title')].map(e => e.textContent);

    it('MISSIONS-14: a finished chapter shows the tick in place of its count; an unfinished one its count', () => {
        const r = show(midway);
        const forest = head(r, 'Kokiri Forest');
        expect(forest?.querySelector('.guide-mark.is-done')?.getAttribute('aria-label')).toBe(
            'Chapter done',
        );
        expect(forest?.querySelector('.ref-acc-badge')).toBeNull();
        expect(forest?.classList.contains('is-done')).toBe(true);
        const deku = head(r, 'Inside the Deku Tree');
        expect(deku?.querySelector('.ref-acc-badge')?.textContent).toBe('0/2');
        expect(deku?.querySelector('.ref-acc-head .guide-mark')).toBeNull();
    });

    it("MISSIONS-14: a chapter with a step the game doesn't record keeps its count, never full or the tick", () => {
        /* gohma unread: the tracked step is done, the other is unknown */
        const r = show(state({ inventory: ['sword', 'slingshot'], flags: { kd: false } }));
        const deku = head(r, 'Inside the Deku Tree');
        /* the count, then what it leaves out on a line of its own (the maintainer, 2026-12-12) */
        const badge = deku?.querySelector('.ref-acc-badge');
        expect([...(badge?.children ?? [])].map(c => [c.className, spokenText(c)])).toEqual([
            ['count-figure', '1/1'],
            ['is-untracked', ', 1 [Not tracked]'],
        ]);
        expect(badge?.classList.contains('has-untracked')).toBe(true);
        expect(deku?.querySelector('.ref-acc-head .guide-mark')).toBeNull();
        /* nor is it marked done in the page (the sdk's chapter status leaves the step out) */
        expect(deku?.classList.contains('is-done')).toBe(false);
    });

    it('MISSIONS-14: "Hide finished chapters" keeps a chapter with a step not tracked', () => {
        /* Dodongo's Cavern is current; the Deku Tree, behind it, has its tracked step done */
        const unread = state({ inventory: ['sword', 'slingshot'], flags: { kd: false } });
        expect(titles(show(unread, { hideFinished: true }))).toEqual([
            "Dodongo's Cavern",
            'Inside the Deku Tree',
        ]);
    });

    it('MISSIONS-15: a chapter ahead that was finished out of order is hidden and not counted', () => {
        const early = state({ inventory: ['sword'], flags: { gohma: false, kd: true } });
        expect(titles(show(early))).toContain("Dodongo's Cavern");
        expect(titles(show(early, { hideFinished: true }))).not.toContain("Dodongo's Cavern");
        const counted = show(early, { hideFinished: true, level: 'found' });
        expect(counted.container.querySelector('.guide-ahead')).toBeNull();
    });

    it('MISSIONS-15: hiding finished chapters drops them, and the current one stays', () => {
        const all = state({ inventory: ['sword', 'slingshot'], flags: { gohma: true, kd: false } });
        expect(titles(show(all))).toEqual([
            "Dodongo's Cavern",
            'Inside the Deku Tree',
            'Kokiri Forest',
        ]);
        expect(titles(show(all, { hideFinished: true }))).toEqual(["Dodongo's Cavern"]);
        /* an unfinished chapter stays, its finished steps with it */
        const r = show(midway, { hideFinished: true });
        expect(titles(r)).toEqual(['Inside the Deku Tree', "Dodongo's Cavern"]);
    });

    it('MISSIONS-39: a chapter finished out of order is not under "Still ahead", and is not counted there', () => {
        const early = state({ inventory: ['sword'], flags: { gohma: false, kd: true } });
        const withJabu: WalkthroughData = {
            chapters: [
                ...story.chapters,
                {
                    id: 'jabu',
                    title: 'Jabu-Jabu',
                    steps: [
                        {
                            id: 'fish',
                            title: 'Feed the fish',
                            text: 'Fish.',
                            done: { flag: 'fed' },
                        },
                    ],
                },
            ],
        };
        /* every chapter ahead finished: no "Still ahead" line at all */
        const done = show(early);
        expect(done.container.querySelector('.guide-ahead')).toBeNull();
        expect(titles(done)).toEqual(['Inside the Deku Tree', "Dodongo's Cavern", 'Kokiri Forest']);
        /* an unfinished one still is, and the count leaves the finished one out */
        const r = show(early, { walkthrough: withJabu, level: 'found' });
        expect(r.container.querySelector('.guide-ahead')?.textContent).toBe(
            'Still ahead: 1 more chapter',
        );
        expect(titles(r)).toEqual(['Inside the Deku Tree', "Dodongo's Cavern", 'Kokiri Forest']);
        expect(titles(show(early, { walkthrough: withJabu }))).toEqual([
            'Inside the Deku Tree',
            "Dodongo's Cavern",
            'Kokiri Forest',
            'Jabu-Jabu',
        ]);
    });

    it.each<SpoilerLevel>(['found', 'left', 'all'])(
        'MISSIONS-39, SPOILERS-10: at %s a finished chapter ahead is drawn as found, an unfinished veiled one beside it is not',
        level => {
            const chapter = (id: string, title: string, flag: string) => ({
                id,
                title,
                revealWhen: { flag: `${id}_seen` },
                steps: [{ id: `${id}_s`, title: `${title} step`, text: 'x', done: { flag } }],
            });
            const veiled: WalkthroughData = {
                chapters: [
                    ...story.chapters.slice(0, 2),
                    chapter('done_early', 'Lake Hylia', 'lake'),
                    chapter('not_yet', 'Water Temple', 'water'),
                ],
            };
            const early = state({
                inventory: ['sword'],
                flags: { gohma: false, lake: true, water: false },
            });
            const r = show(early, { level, walkthrough: veiled });
            /* done, so found: the save shows it, as it did under "Still ahead" (reach is met) */
            expect(titles(r).slice(0, 2)).toEqual(['Inside the Deku Tree', 'Lake Hylia']);
            const text = r.text();
            expect(text.includes('Water Temple')).toBe(level === 'all');
            const unseen = r.container.querySelector('[data-unseen="chapter:not_yet"]');
            /* SPOILERS-54: never a "?" row that opens, the one left ahead is counted at both */
            expect(unseen).toBeNull();
            expect(r.container.querySelector('.guide-ahead')?.textContent).toBe(
                level === 'all' ? 'Still ahead' : 'Still ahead: 1 more chapter',
            );
        },
    );

    it('MISSIONS-39: two finished chapters ahead go newest first after the current one; the count is plural', () => {
        const extra = (id: string, title: string, flag: string) => ({
            id,
            title,
            steps: [{ id: `${id}_s`, title: `${title} step`, text: 'x', done: { flag } }],
        });
        const wt: WalkthroughData = {
            chapters: [
                ...story.chapters.slice(0, 2),
                extra('a', 'Lake Hylia', 'a'),
                extra('b', 'Zora River', 'b'),
                extra('c', 'Water Temple', 'c'),
                extra('d', 'Fire Temple', 'd'),
                extra('e', 'Spirit Temple', 'e'),
            ],
        };
        const s = state({
            inventory: ['sword'],
            flags: { gohma: false, a: true, b: true, c: false, d: false, e: false },
        });
        const r = show(s, { level: 'found', walkthrough: wt });
        expect(titles(r)).toEqual([
            'Inside the Deku Tree',
            'Zora River',
            'Lake Hylia',
            'Kokiri Forest',
        ]);
        expect(r.container.querySelector('.guide-ahead')?.textContent).toBe(
            'Still ahead: 3 more chapters',
        );
        const hidden = show(s, { level: 'found', walkthrough: wt, hideFinished: true });
        expect(titles(hidden)).toEqual(['Inside the Deku Tree']);
        expect(hidden.container.querySelector('.guide-ahead')?.textContent).toBe(
            'Still ahead: 3 more chapters',
        );
    });

    it('MISSIONS-16, SPOILERS-10: level 1 counts the chapters still to come without naming them', () => {
        const r = show(midway, { level: 'found' });
        expect(titles(r)).toEqual(['Inside the Deku Tree', 'Kokiri Forest']);
        expect(r.container.querySelector('.guide-ahead')?.textContent).toBe(
            'Still ahead: 1 more chapter',
        );
        expect(r.text()).not.toContain('Dodongo');
        expect(titles(show(midway))).toContain("Dodongo's Cavern");
        /* SPOILERS-54: the middle level counts them too, one line that opens nothing */
        const middle = show(midway, { level: 'left' });
        expect(titles(middle)).not.toContain("Dodongo's Cavern");
        expect(middle.container.querySelector('.guide-ahead')?.textContent).toBe(
            'Still ahead: 1 more chapter',
        );
        expect(middle.container.querySelector('.guide-ahead button')).toBeNull();
    });

    it("SPOILERS-54, SPOILERS-13: a chapter ahead whose pack reveal doesn't hold is counted at level 2, drawn once revealed", () => {
        const veiled: WalkthroughData = {
            chapters: story.chapters.map(c =>
                c.title === "Dodongo's Cavern" ? { ...c, revealWhen: { flag: 'cavern_seen' } } : c,
            ),
        };
        const cavern = veiled.chapters.find(c => c.title === "Dodongo's Cavern");
        const r = show(midway, { level: 'left', walkthrough: veiled });
        expect(r.text()).not.toContain('Dodongo');
        expect(r.container.querySelector(`[data-unseen="chapter:${cavern?.id}"]`)).toBeNull();
        const revealed = show(midway, {
            level: 'left',
            walkthrough: veiled,
            reveals: [`chapter:${cavern?.id}`],
        });
        expect(titles(revealed)).toContain("Dodongo's Cavern");
    });
});

describe('MISSIONS-14: one count over all of a chapter’s cards (#765)', () => {
    const step = (
        id: string,
        done?: WalkthroughData['chapters'][number]['steps'][number]['done'],
    ) => ({
        id,
        title: `Step ${id}`,
        text: 't',
        ...(done ? { done } : {}),
    });
    /* two of the four cards are not recorded by the game, as in the Deku Tree */
    const deku = {
        id: 'deku',
        title: 'Deku',
        steps: [
            step('enter'),
            step('sling', { has: 'slingshot' }),
            step('map'),
            step('gohma', { flag: 'gohma' }),
        ],
    };
    const after = { id: 'after', title: 'After', steps: [step('later', { flag: 'later' })] };
    const draw = (chapters: WalkthroughData['chapters'], s: GameState) =>
        render(
            underSpoilers(
                <Walkthrough
                    walkthrough={{ chapters }}
                    state={s}
                    ctx={{}}
                    guide={guide()}
                    shuffling="plain"
                />,
                scopeAt('all', { state: s }),
            ),
        );
    const badgeOf = (r: ReturnType<typeof draw>, title: string) =>
        [...r.container.querySelectorAll('.guide-chapter')]
            .find(c => c.querySelector('.ref-acc-title')?.textContent === title)
            ?.querySelector('.ref-acc-badge');

    it('none done: 0 of all four, and no unknown mark', () => {
        const r = draw([deku, after], state({ flags: { gohma: false, later: false } }));
        expect(badgeOf(r, 'Deku')?.textContent).toBe('0/4');
        expect(badgeOf(r, 'Deku')?.querySelector('.unknown-mark')).toBeNull();
    });

    it('a step the game does not record counts as done once a later step is done', () => {
        const r = draw(
            [deku, after],
            state({ inventory: ['slingshot'], flags: { gohma: false, later: false } }),
        );
        /* "enter" is passed (the slingshot is later); "map" still has Gohma after it, undone */
        expect(badgeOf(r, 'Deku')?.textContent).toBe('2/4');
    });

    it('the last card done, with unrecorded ones before it: the chapter still shows its tick, and no count', () => {
        const r = draw(
            [deku, after],
            state({ inventory: ['slingshot'], flags: { gohma: true, later: false } }),
        );
        const head = [...r.container.querySelectorAll('.guide-chapter')].find(
            c => c.querySelector('.ref-acc-title')?.textContent === 'Deku',
        );
        expect(head?.querySelector('.guide-mark.is-done')).not.toBeNull();
        expect(head?.querySelector('.ref-acc-badge')).toBeNull();
    });

    it('an unrecorded last step is to do until something after it is done: it keeps the chapter short of full', () => {
        const chapter = { id: 'c', title: 'C', steps: [step('a', { flag: 'a' }), step('z')] };
        const r = draw([chapter], state({ flags: { a: true } }));
        expect(badgeOf(r, 'C')?.textContent).toBe('1/2');
    });

    it('a chapter whose only recorded steps are unread flags has no count: nothing in it is known', () => {
        const chapter = {
            id: 'c',
            title: 'C',
            steps: [step('u'), step('f', { flag: 'not-streamed' }), step('z')],
        };
        const r = draw([chapter, after], state({ flags: { later: false } }));
        const badge = badgeOf(r, 'C');
        expect(badge).toBeNull();
    });

    it('an unrecorded step after the last one done, with a later step still undone, is to do: 1 of 3', () => {
        const chapter = {
            id: 'c',
            title: 'C',
            steps: [step('a', { flag: 'a' }), step('z'), step('b', { flag: 'b' })],
        };
        const r = draw([chapter], state({ flags: { a: true, b: false } }));
        expect(badgeOf(r, 'C')?.textContent).toBe('1/3');
        expect(badgeOf(r, 'C')?.querySelector('.unknown-mark')).toBeNull();
    });

    it('a flag that is not read stays aside with the unknown mark: no count on a guess', () => {
        const chapter = {
            id: 'c',
            title: 'C',
            steps: [step('u'), step('f', { flag: 'not-streamed' }), step('g', { has: 'sword' })],
        };
        const r = draw([chapter, after], state({ inventory: ['sword'], flags: { later: false } }));
        const badge = badgeOf(r, 'C');
        expect(badge?.querySelector('.count-figure')?.textContent).toBe('2/2');
        expect(badge?.querySelector('.unknown-mark')).not.toBeNull();
    });
});
