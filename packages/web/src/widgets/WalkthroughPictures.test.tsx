import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SpoilerLevel, Walkthrough as WalkthroughData } from '@mabelguide/sdk';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GuideContext } from '../prompt/guide-context.js';
import { state } from '../testing/fixtures.js';
import { stubGuide } from '../testing/guide.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { Walkthrough } from './Walkthrough.js';
import type { StepArt } from './step-art.js';

/* the sword is done and the slingshot is next; Gohma comes after it, in the same chapter */
const wt: WalkthroughData = {
    chapters: [
        {
            id: 'forest',
            title: 'Kokiri Forest',
            steps: [
                { id: 'sword', title: 'Get the sword', text: 'Crawl.', done: { has: 'sword' } },
            ],
        },
        {
            id: 'deku',
            title: 'Inside the Deku Tree',
            locationId: 'deku_tree',
            steps: [
                {
                    id: 'sling',
                    title: 'Find the Slingshot',
                    text: 'Upstairs.',
                    done: { has: 'sling' },
                },
                { id: 'gohma', title: 'Beat Gohma', text: 'Go down.', done: { flag: 'gohma' } },
                { id: 'plain', title: 'Leave', text: 'Out.' },
            ],
        },
    ],
};
const midway = state({ inventory: ['sword'], flags: { gohma: false } });
const ART: StepArt = {
    place: { url: '/place.png', at: { fu: 0.4, fv: 0.6 } },
    subjects: ['/boss.png'],
};

function draw(
    opts: {
        art?: (id: string) => StepArt | null;
        level?: SpoilerLevel;
        visited?: string[];
        reveals?: string[];
    } = {},
) {
    const asked: string[] = [];
    const guide: GuideContext = stubGuide({
        stepArt: step => {
            asked.push(step.id);
            return opts.art ? opts.art(step.id) : ART;
        },
    });
    const r = render(
        underSpoilers(
            <Walkthrough
                walkthrough={wt}
                state={midway}
                ctx={{}}
                guide={guide}
                shuffling="plain"
            />,
            scopeAt(opts.level ?? 'all', {
                state: midway,
                visited: opts.visited,
                reveals: opts.reveals,
                here: 'temple',
            }),
        ),
    );
    return { r, asked };
}

afterEach(() => vi.unstubAllGlobals());

/* the test DOM matches no query, as a phone does; an iPad is one that matches */
const screen = (wide: boolean) =>
    vi.stubGlobal('matchMedia', () => ({
        matches: wide,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
    }));

describe('MISSIONS-42: the next step is a big picture card', () => {
    it('MISSIONS-42: the place behind, who the step is about in front', () => {
        const { r } = draw();
        const card = r.container.querySelector('.guide-next.has-pic');
        expect(
            card?.querySelector('.step-pic.is-hero img.step-pic-place')?.getAttribute('src'),
        ).toBe('/place.png');
        expect(card?.querySelector('.step-pic-subjects img')?.getAttribute('src')).toBe(
            '/boss.png',
        );
        expect(card?.querySelector('.step-pic-ring')).toBeNull();
        expect(card?.querySelector('.guide-next-title')?.textContent).toBe('Find the Slingshot');
    });

    it('MISSIONS-42: with nobody to show, a ring marks the spot', () => {
        const { r } = draw({ art: () => ({ place: ART.place, subjects: [] }) });
        const pic = r.container.querySelector('.guide-next .step-pic.is-hero');
        expect(pic?.querySelector('.step-pic-ring')).not.toBeNull();
        expect(pic?.querySelector('.step-pic-subjects')).toBeNull();
    });

    it("MISSIONS-42: the picture is moved so the pin's spot is at its centre", () => {
        const { r } = draw();
        const place = r.container.querySelector<HTMLElement>('.guide-next .step-pic-place');
        expect(place?.style.transform).toBe('translate(-40%, -60%)');
    });

    it('MISSIONS-42: a step with no pin gets the whole place, no spot, no ring', () => {
        const { r } = draw({
            art: () => ({ place: { url: '/whole.png', at: null }, subjects: [] }),
        });
        const pic = r.container.querySelector<HTMLElement>('.guide-next .step-pic');
        expect(pic?.classList.contains('is-whole')).toBe(true);
        expect(pic?.querySelector<HTMLElement>('.step-pic-place')?.style.transform).toBe('');
        expect(pic?.querySelector('.step-pic-ring')).toBeNull();
    });
});

describe("MISSIONS-50: no pictures, today's look", () => {
    it.each([
        ['a pack with no pictures', () => null],
        ['no guide that draws them', undefined],
    ])('MISSIONS-50: %s draws the plain card and list, no frame', (_why, art) => {
        const r = art
            ? draw({ art }).r
            : render(
                  underSpoilers(
                      <Walkthrough
                          walkthrough={wt}
                          state={midway}
                          ctx={{}}
                          guide={stubGuide()}
                          shuffling="plain"
                      />,
                      scopeAt('all', { state: midway }),
                  ),
              );
        expect(r.container.querySelector('.step-pic')).toBeNull();
        expect(r.container.querySelector('.step-grid, .step-trail')).toBeNull();
        expect(r.container.querySelector('.guide-next.has-pic')).toBeNull();
        expect(r.container.querySelectorAll('ol.guide-steps > li').length).toBe(3);
    });

    it('MISSIONS-50: a step with none among cards is the same size, with its name alone', () => {
        screen(true);
        const { r } = draw({ art: id => (id === 'plain' ? null : ART) });
        const tiles = [...r.container.querySelectorAll('.step-grid .actor-tile')];
        expect(tiles.map(t => t.querySelector('.actor-tile-name')?.textContent)).toEqual([
            'Find the Slingshot',
            'Beat Gohma',
            'Leave',
        ]);
        expect(tiles[2]?.querySelector('.step-pic.is-bare')).not.toBeNull();
        expect(tiles[2]?.querySelector('.actor-tile-blank')).toBeNull();
    });
});

describe('MISSIONS-52: a loaded subject is marked small or not', () => {
    it('MISSIONS-52: a 16 px icon is marked small once it has loaded, a large model is not', () => {
        const { r } = draw({ art: () => ({ place: null, subjects: ['/icon.png', '/model.png'] }) });
        const [icon, model] = [
            ...r.container.querySelectorAll<HTMLImageElement>('.guide-next .step-pic-subjects img'),
        ];
        for (const [img, height] of [
            [icon, 16],
            [model, 512],
        ] as const) {
            Object.defineProperty(img, 'naturalHeight', { value: height });
            act(() => void img?.dispatchEvent(new Event('load')));
        }
        expect(icon?.classList.contains('is-small-art')).toBe(true);
        expect(model?.classList.contains('is-small-art')).toBe(false);
    });
});

describe('MISSIONS-45: picture cards', () => {
    it('MISSIONS-45: a card each, the next outlined, the tick only on a finished one', () => {
        screen(true);
        const { r } = draw();
        expect(r.container.querySelectorAll('.step-grid .actor-tile').length).toBe(3);
        expect(
            r.container.querySelector('.step-grid .actor-tile.is-next .actor-tile-name')
                ?.textContent,
        ).toBe('Find the Slingshot');
        expect(r.container.querySelectorAll('.step-grid .actor-tile-badge').length).toBe(1);
        /* the sword's chapter is closed: open it to see its done card */
        r.click(r.button(/Kokiri Forest/));
        const done = r.container.querySelector('.actor-tile.is-done');
        expect(done?.querySelector('.actor-tile-badge .guide-mark.is-done')).not.toBeNull();
    });

    it("MISSIONS-45: a tap opens the step's text under its row, the same card closes it", () => {
        screen(true);
        const { r } = draw();
        const gohma = r.container.querySelectorAll<HTMLElement>('.step-grid .actor-tile-btn')[1];
        r.click(gohma);
        expect(r.container.querySelector('.actor-details')?.textContent).toContain('Go down.');
        r.click(gohma);
        expect(r.container.querySelector('.actor-details')).toBeNull();
    });
});

describe('MISSIONS-46: the trail', () => {
    it('MISSIONS-46: on a phone each step is a round picture on a line, the next marked', () => {
        screen(false);
        const { r } = draw();
        expect(r.container.querySelector('.step-grid')).toBeNull();
        const stops = [...r.container.querySelectorAll('ol.step-trail > li.step-stop')];
        expect(stops.length).toBe(3);
        expect(stops.every(s => s.querySelector('.step-pic.is-round'))).toBe(true);
        expect(stops.map(s => s.classList.contains('is-next'))).toEqual([true, false, false]);
        r.click(r.button(/Beat Gohma/));
        expect(r.text()).toContain('Go down.');
    });
});

describe('MISSIONS-47: a finished step is not struck through', () => {
    it("MISSIONS-47: the stylesheet draws no line through a done step's name", () => {
        const css = readFileSync(join(__dirname, 'guide.css'), 'utf8');
        const rule = /\.guide-step\.is-done \.guide-entry-title \{[^}]*\}/.exec(css)?.[0] ?? '';
        expect(rule).not.toBe('');
        expect(rule).not.toContain('line-through');
    });
});

describe("MISSIONS-48: a finished chapter carries its last step's picture", () => {
    it('MISSIONS-48: one small picture before the name of a closed finished chapter only', () => {
        const { r } = draw();
        const heads = [...r.container.querySelectorAll('.guide-chapter')];
        const finished = heads.find(h => h.textContent?.includes('Kokiri Forest'));
        expect(finished?.querySelectorAll('.ref-acc-head .step-pic.is-mini').length).toBe(1);
        const open = heads.find(h => h.textContent?.includes('Deku Tree'));
        expect(open?.querySelector('.ref-acc-head .step-pic')).toBeNull();
    });

    it('MISSIONS-48: none when its last step has no picture', () => {
        const { r } = draw({ art: id => (id === 'sword' ? null : ART) });
        expect(r.container.querySelector('.ref-acc-head .step-pic')).toBeNull();
    });
});

describe('SPOILERS-53: a picture is a spoiler of its own', () => {
    it.each<[SpoilerLevel, string[]]>([
        ['left', ['sword']],
        ['all', ['sling', 'sling', 'sword', 'sling', 'gohma', 'plain']],
    ])('SPOILERS-53: at %s the art is asked only for the steps allowed', (level, expected) => {
        const { asked } = draw({ level });
        expect(new Set(asked)).toEqual(new Set(expected));
        expect(asked.includes('gohma')).toBe(level === 'all');
    });

    it('SPOILERS-53: at "Only what I\'ve found" the next picture waits for Hint', () => {
        const { r } = draw({ level: 'found' });
        expect(r.container.querySelector('.guide-next.has-pic')).toBeNull();
        r.click(r.button('Hint'));
        expect(r.container.querySelector('.guide-next.has-pic')).not.toBeNull();
    });
});

describe('SPOILERS-54: Next at the middle level, SPOILERS-55: its picture at the first', () => {
    it('SPOILERS-54, SPOILERS-79: the directions and the picture wait for Show how at the middle level, for Hint at the first', () => {
        const middle = draw({ level: 'left' }).r;
        expect(middle.button('Hint')).toBeUndefined();
        expect(middle.button('Show how')).toBeDefined();
        expect(middle.container.querySelector('.guide-next .guide-step-text')).toBeNull();
        expect(middle.container.querySelector('.guide-next.has-pic')).toBeNull();
        const shown = draw({ level: 'left', reveals: ['how:sling'] }).r;
        expect(shown.container.querySelector('.guide-next .guide-step-text')?.textContent).toBe(
            'Upstairs.',
        );
        expect(shown.container.querySelector('.guide-next.has-pic')).not.toBeNull();
        const first = draw({ level: 'found' }).r;
        expect(first.button('Hint')).toBeDefined();
        expect(first.container.querySelector('.guide-next .guide-step-text')).toBeNull();
    });

    it('SPOILERS-79: before Show how the middle level draws the visited place alone, as the first does', () => {
        const r = draw({ level: 'left', visited: ['deku_tree'] }).r;
        const pic = r.container.querySelector<HTMLElement>('.guide-next .step-pic');
        expect(pic?.classList.contains('is-whole')).toBe(true);
        expect(pic?.querySelector('.step-pic-ring')).toBeNull();
        expect(pic?.querySelector('.step-pic-subjects')).toBeNull();
        expect(draw({ level: 'left' }).r.container.querySelector('.guide-next.has-pic')).toBeNull();
    });

    it('SPOILERS-55: before Hint the visited place alone: no spot, no ring, nobody', () => {
        const pic = (r: ReturnType<typeof draw>['r']) =>
            r.container.querySelector<HTMLElement>('.guide-next .step-pic');
        const been = draw({ level: 'found', visited: ['deku_tree'] }).r;
        expect(pic(been)?.querySelector('.step-pic-place')).not.toBeNull();
        expect(pic(been)?.classList.contains('is-whole')).toBe(true);
        expect(pic(been)?.querySelector<HTMLElement>('.step-pic-place')?.style.transform).toBe('');
        expect(pic(been)?.querySelector('.step-pic-ring')).toBeNull();
        expect(pic(been)?.querySelector('.step-pic-subjects')).toBeNull();
        const notBeen = draw({ level: 'found' }).r;
        expect(notBeen.container.querySelector('.guide-next.has-pic')).toBeNull();
        /* after Hint it is drawn whole: the spot and who */
        been.click(been.button('Hint'));
        expect(pic(been)?.classList.contains('is-whole')).toBe(false);
        expect(pic(been)?.querySelector('.step-pic-subjects')).not.toBeNull();
    });
});

describe('SPOILERS-56: "?" cards and stops', () => {
    it('SPOILERS-56: a card is a "?" the size of the others, and opens to its Reveal', () => {
        screen(true);
        const { r } = draw({ level: 'left', reveals: ['how:sling'] });
        const tiles = [...r.container.querySelectorAll<HTMLElement>('.step-grid .actor-tile')];
        expect(tiles.length).toBe(3);
        expect(tiles[1]?.querySelector('.step-pic.is-card.is-unseen')).not.toBeNull();
        expect(tiles[1]?.textContent).not.toContain('Gohma');
        r.click(tiles[1]?.querySelector<HTMLElement>('.actor-tile-btn') ?? undefined);
        expect(r.container.querySelector('.actor-details')?.textContent).toContain('Reveal');
    });

    it('SPOILERS-56: the phone trail has a "?" stop with its Reveal', () => {
        screen(false);
        const { r } = draw({ level: 'left', reveals: ['how:sling'] });
        const stop = r.container.querySelector('ol.step-trail > li[data-unseen="step:gohma"]');
        expect(stop?.querySelector('.step-pic.is-round.is-unseen')).not.toBeNull();
        expect(stop?.textContent).toContain('Reveal');
        expect(stop?.textContent).not.toContain('Gohma');
    });

    it('SPOILERS-56: a list with no picture at all keeps its "?" rows', () => {
        const { r } = draw({ level: 'left', art: () => null, reveals: ['how:sling'] });
        expect(r.container.querySelector('.step-pic')).toBeNull();
        expect(
            r.container.querySelector('ol.guide-steps [data-unseen="step:gohma"]'),
        ).not.toBeNull();
    });
});

describe('SPOILERS-53: never an empty box', () => {
    it('SPOILERS-53: a step the game cannot track is a "?" below Everything, unless revealed', () => {
        screen(true);
        const names = (level: SpoilerLevel, reveals: string[] = []) => {
            const s = midway;
            const r = render(
                underSpoilers(
                    <Walkthrough
                        walkthrough={wt}
                        state={s}
                        ctx={{}}
                        guide={stubGuide({ stepArt: () => ART, hasStepArt: () => true })}
                        shuffling="plain"
                    />,
                    scopeAt(level, { state: s, reveals, here: 'temple' }),
                ),
            );
            return [...r.container.querySelectorAll('.step-grid .actor-tile')].map(t =>
                t.querySelector('.step-pic.is-unseen')
                    ? '?'
                    : t.querySelector('.step-pic-place')
                      ? 'picture'
                      : 'EMPTY',
            );
        };
        /* the slingshot is next, Gohma is not tracked as done, "Leave" has no done condition */
        expect(names('left', ['how:sling'])).toEqual(['picture', '?', '?']);
        expect(names('left')).toEqual(['?', '?', '?']);
        /* before Hint the next step's "?" stands where its picture goes, in the same cards */
        expect(names('found')).toEqual(['?', '?', '?']);
        expect(names('all')).toEqual(['picture', 'picture', 'picture']);
        expect(names('left', ['how:sling', 'step:gohma', 'step:plain'])).toEqual([
            'picture',
            'picture',
            'picture',
        ]);
    });
});

describe('SPOILERS-59: the next step before Hint has no empty box', () => {
    /* the sword is done and has its picture; the slingshot, next in the same chapter, waits for Hint */
    const one: WalkthroughData = {
        chapters: [
            {
                id: 'forest',
                title: 'Kokiri Forest',
                locationId: 'forest',
                steps: [
                    { id: 'sword', title: 'Get the sword', text: 'Crawl.', done: { has: 'sword' } },
                    {
                        id: 'sling',
                        title: 'Find the Slingshot',
                        text: 'Up.',
                        done: { has: 'sling' },
                    },
                ],
            },
        ],
    };
    const drawn = (level: SpoilerLevel, asked: string[] = []) => {
        const s = state({ inventory: ['sword'] });
        return render(
            underSpoilers(
                <Walkthrough
                    walkthrough={one}
                    state={s}
                    ctx={{}}
                    guide={stubGuide({
                        stepArt: step => (asked.push(step.id), ART),
                    })}
                    shuffling="plain"
                />,
                scopeAt(level, { state: s, here: 'temple' }),
            ),
        );
    };
    it('SPOILERS-59: the next step on a card shows its name with a "?" where the picture goes', () => {
        screen(true);
        const r = drawn('found');
        const tile = r.container.querySelector('.step-grid .actor-tile.is-next');
        expect(tile?.textContent).toContain('Find the Slingshot');
        expect(tile?.querySelector('.step-pic.is-card.is-unseen')).not.toBeNull();
        expect(tile?.querySelector('.step-pic.is-bare')).toBeNull();
    });

    it('SPOILERS-59: the next step on the phone trail has a "?" stop, named', () => {
        screen(false);
        const r = drawn('found');
        const stop = r.container.querySelector('ol.step-trail li.is-next');
        expect(stop?.textContent).toContain('Find the Slingshot');
        expect(stop?.querySelector('.step-pic.is-round.is-unseen')).not.toBeNull();
    });

    it('SPOILERS-59: no step of the chapter is drawn as an empty (bare) picture at any level', () => {
        for (const wide of [true, false]) {
            screen(wide);
            for (const level of ['found', 'left', 'all'] as const)
                expect(drawn(level).container.querySelector('.step-pic.is-bare')).toBeNull();
        }
    });

    it('SPOILERS-59: the withheld step’s picture is never asked for; the others are', () => {
        screen(true);
        const found: string[] = [];
        drawn('found', found);
        expect(found).toContain('sword');
        expect(found).not.toContain('sling');
        const all: string[] = [];
        drawn('all', all);
        expect(all).toContain('sling');
    });

    it('SPOILERS-59: the next stop’s "?" keeps the accent ring, not the grey one', () => {
        const css = readFileSync(join(import.meta.dirname, 'step-pictures.css'), 'utf8');
        const grey = css.indexOf('.step-trail .step-pic.is-round.is-unseen {');
        const accent = css.indexOf('.step-trail .is-next .step-pic.is-round.is-unseen {');
        expect(grey).toBeGreaterThan(0);
        expect(accent).toBeGreaterThan(grey);
        expect(css.slice(accent, css.indexOf('}', accent))).toContain(
            'border-color: var(--accent)',
        );
    });
});
