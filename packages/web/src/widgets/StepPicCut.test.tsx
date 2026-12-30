import type { MapLayer, SpoilerLevel, Walkthrough as WalkthroughData } from '@gameslate/sdk';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { guideContext } from '../prompt/guide-context.js';
import { oneLayerMap, pin, state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { RowPicture } from './RowPicture.js';
import { Walkthrough } from './Walkthrough.js';

/* SPOILERS-85, through the real guide wiring (no stubbed stepArt): the Next card, a step's card in
 * its chapter, the trail and a row's picture all draw the cells the Map draws. */

const oldStep = { id: 'old', title: 'Get in', text: 'In.', done: { flag: 'old' }, pinId: 'pin_b' };
const wt: WalkthroughData = {
    chapters: [
        {
            id: 'deku',
            title: 'Inside the Deku Tree',
            locationId: 'deku_tree',
            steps: [
                oldStep,
                {
                    id: 'sling',
                    title: 'Find the Slingshot',
                    text: 'Upstairs.',
                    done: { has: 'sling' },
                    pinId: 'pin_b',
                },
            ],
        },
    ],
};

const rect = (cell: string, x: number) =>
    `<rect data-cell="${cell}" x="${x}" y="0" width="30" height="100" fill="#aaa"/>`;
const SVG = (body = [rect('a', 0), rect('b', 30), rect('c', 60)].join('')) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${body}</svg>`;

type Layer = Pick<MapLayer, 'exploredWhen' | 'secretWhen' | 'drawnWhen'>;
const flag = (...names: string[]) => Object.fromEntries(names.map(n => [n, { flag: n }]));

interface Draw {
    level?: SpoilerLevel;
    flags?: Record<string, boolean>;
    layer?: Layer;
    svg?: string;
    wide?: boolean;
    fetch?: (url: string) => Promise<Response>;
}

const fetched: string[] = [];

function realGuide(s: ReturnType<typeof state>, layer: Layer) {
    const base = oneLayerMap([pin('pin_b', { world: [40, 0, 50], cell: 'b' })]);
    const [first] = base.layers;
    if (!first) throw new Error('no layer');
    const map = { ...base, layers: [{ ...first, ...layer }] };
    return guideContext({
        catalogue: undefined,
        gameId: 'oot',
        localIcons: new Set(),
        imageExt: 'webp',
        gameState: s,
        locMap: undefined,
        locationNames: { deku_tree: { name: 'Deku Tree', map } },
        routeTo: () => undefined,
        ask: () => undefined,
        art: { rev: 'r1', maps: new Set(['f1']), actors: new Set(), actorNotes: null },
    });
}

const settle = () =>
    act(async () => {
        if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(0);
        else await new Promise(r => setTimeout(r, 0));
    });

async function draw(o: Draw = {}) {
    const s = state({ flags: { old: true, a: false, b: false, c: false, ...o.flags } });
    const guide = realGuide(s, o.layer ?? { exploredWhen: flag('a', 'b', 'c') });
    vi.stubGlobal('fetch', (url: string) => {
        fetched.push(url);
        return o.fetch
            ? o.fetch(url)
            : Promise.resolve(new Response(o.svg ?? SVG(), { status: 200 }));
    });
    vi.stubGlobal('matchMedia', () => ({
        matches: o.wide ?? false,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
    }));
    const r = render(
        underSpoilers(
            <Walkthrough walkthrough={wt} state={s} ctx={{}} guide={guide} shuffling="plain" />,
            scopeAt(o.level ?? 'found', { state: s, visited: ['deku_tree'], here: 'temple' }),
        ),
    );
    await settle();
    return { r, s, guide };
}

const cells = (r: { container: HTMLElement }, where: string) =>
    [...r.container.querySelectorAll(`${where} clipPath [data-cell]`)].map(e =>
        e.getAttribute('data-cell'),
    );

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    fetched.length = 0;
});

describe('SPOILERS-85: every picture of a step draws the cells the Map draws', () => {
    it("SPOILERS-85: a step's card in its chapter, through the real guide", async () => {
        const { r } = await draw({ wide: true, flags: { a: true } });
        /* a drawn room, and the pin's own (a card's directions count as open) */
        expect(cells(r, '.step-grid')).toEqual(['a', 'b']);
    });

    it('SPOILERS-85: the phone’s trail', async () => {
        const { r } = await draw({ wide: false, flags: { a: true } });
        expect(cells(r, 'ol.step-trail')).toEqual(['a', 'b']);
    });

    it('SPOILERS-85: a row’s picture (RowPicture)', async () => {
        const { s, guide } = await draw({ flags: { a: true } });
        const art = guide.stepArt?.(oldStep, 'deku_tree') ?? null;
        const r = render(
            underSpoilers(
                <RowPicture art={art} aligned={false} variant="card" />,
                scopeAt('found', { state: s, visited: ['deku_tree'] }),
            ),
        );
        await settle();
        expect(cells(r, '.step-pic')).toEqual(['a', 'b']);
    });

    it('SPOILERS-85: the Next card through the real guide: the state and the pin’s cell arrive', async () => {
        const { r } = await draw({ flags: { a: true } });
        expect(cells(r, '.guide-next')).toEqual(['a']);
        r.click(r.button('Hint'));
        await settle();
        expect(cells(r, '.guide-next')).toEqual(['a', 'b']);
    });

    it('SPOILERS-59, 85: no card, trail stop or Next card is a box when no cell is drawn', async () => {
        const shut = {
            exploredWhen: flag('a', 'b', 'c'),
            secretWhen: flag('a', 'b', 'c'),
        };
        for (const wide of [true, false]) {
            const { r } = await draw({ wide, layer: shut });
            /* the next step's "?" waits for Hint and is no picture */
            expect(r.container.querySelector('.step-pic:not(.is-unseen)')).toBeNull();
        }
    });
});

describe('SPOILERS-85: a whole picture covers its card, a pinned one keeps its shape', () => {
    const fitOf = async (step: typeof oldStep) => {
        const { s, guide } = await draw({ flags: { a: true } });
        const art = guide.stepArt?.(step, 'deku_tree') ?? null;
        const r = render(
            underSpoilers(
                <RowPicture art={art} aligned={false} variant="card" />,
                scopeAt('found', { state: s, visited: ['deku_tree'] }),
            ),
        );
        await settle();
        const cut = r.container.querySelector<HTMLElement>('.step-pic-cut');
        return { cut, svg: cut?.querySelector('svg') };
    };

    it('SPOILERS-85: no pin: cropped to cover, not stretched, with no inline shape', async () => {
        const { cut, svg } = await fitOf({ ...oldStep, pinId: undefined as never });
        expect(cut).not.toBeNull();
        expect(cut?.style.aspectRatio).toBe('');
        expect(svg?.getAttribute('preserveAspectRatio')).toBe('xMidYMid slice');
    });

    it('SPOILERS-85: a pin: the floor’s own shape, drawn as the Map draws it', async () => {
        const { cut, svg } = await fitOf(oldStep);
        expect(cut?.style.aspectRatio).toBe('100 / 100');
        expect(svg?.getAttribute('preserveAspectRatio')).toBe('none');
    });
});

describe('SPOILERS-85, SPOILERS-13: a picture cut at another level is cut as that level does', () => {
    it('SPOILERS-85: a revealed row’s fogged floor is drawn whole, as "Everything" draws it', async () => {
        const { s, guide } = await draw({ flags: { a: false } });
        const art = guide.stepArt?.(oldStep, 'deku_tree') ?? null;
        const cells = art?.place?.cells;
        if (!art?.place || !cells) throw new Error('no cells');
        fetched.length = 0;
        const revealed = {
            ...art,
            place: { ...art.place, cells: { ...cells, level: 'all' as const } },
        };
        const r = render(
            underSpoilers(
                <RowPicture art={revealed} aligned={false} variant="card" />,
                scopeAt('found', { state: s, visited: ['deku_tree'] }),
            ),
        );
        await settle();
        expect(r.container.querySelector('img.step-pic-place')).not.toBeNull();
        expect(fetched).toEqual([]);
    });
});

describe('SPOILERS-85: the pin’s room is lifted from the level’s hold only', () => {
    it('SPOILERS-85, MAP-170: a secret room shut stays shut after Hint, as on the Map', async () => {
        const { r } = await draw({
            layer: { exploredWhen: flag('a', 'b', 'c'), secretWhen: flag('b') },
        });
        r.click(r.button('Hint'));
        await settle();
        expect(r.container.querySelector('.guide-next .step-pic')).toBeNull();
    });

    it('SPOILERS-85, MAP-580: a room the game hasn’t marked drawn stays out after Hint', async () => {
        const { r } = await draw({
            flags: { a: true },
            layer: { exploredWhen: flag('a', 'b', 'c'), drawnWhen: flag('b') },
        });
        r.click(r.button('Hint'));
        await settle();
        expect(cells(r, '.guide-next')).toEqual(['a']);
    });

    it('SPOILERS-85, MAP-170: a secret room that is open is lifted like any other', async () => {
        const { r } = await draw({
            flags: { b: true },
            layer: { exploredWhen: flag('a', 'b', 'c'), secretWhen: flag('b') },
        });
        expect(cells(r, '.guide-next')).toEqual(['b']);
        r.click(r.button('Hint'));
        await settle();
        expect(cells(r, '.guide-next')).toEqual(['b']);
    });
});

describe('SPOILERS-85: what counts as drawn is what the Map’s own cut draws', () => {
    it('SPOILERS-85: a line carrying a cell tag cuts nothing, so it is no picture', async () => {
        const line = '<line data-cell="a" x1="0" y1="0" x2="100" y2="100" stroke="#fff"/>';
        const { r } = await draw({
            flags: { a: true },
            layer: { exploredWhen: flag('a') },
            svg: SVG(line),
            wide: true,
        });
        expect(r.container.querySelector('.step-pic:not(.is-unseen)')).toBeNull();
    });

    it('SPOILERS-85: a room the layer doesn’t name is drawn always, and is a picture', async () => {
        const { r } = await draw({ layer: { exploredWhen: flag('a') }, svg: SVG(rect('z', 0)) });
        expect(cells(r, '.guide-next')).toEqual(['z']);
    });
});

describe('SPOILERS-85: a floor with a drawnWhen is cut at every level, as the Map’s is', () => {
    it('MAP-581, SPOILERS-85: at Everything an unmet drawnWhen room is left out', async () => {
        const { r } = await draw({ level: 'all', layer: { drawnWhen: flag('b') } });
        expect(cells(r, '.guide-next')).toEqual(['a', 'c']);
    });
});

describe('SPOILERS-85: a drawing that is not there leaves no picture, and the page goes on', () => {
    it('SPOILERS-85: a 404 draws no picture and no box, and is not asked again', async () => {
        const { r } = await draw({
            fetch: () => Promise.resolve(new Response('', { status: 404 })),
        });
        expect(r.container.querySelector('.guide-next .step-pic')).toBeNull();
        expect(r.container.querySelector('.guide-next-title')?.textContent).toBe(
            'Find the Slingshot',
        );
    });

    it('SPOILERS-85: a drawing that is not an svg draws no picture and no box', async () => {
        const { r } = await draw({ svg: 'not an svg' });
        expect(r.container.querySelector('.guide-next .step-pic')).toBeNull();
    });

    for (const [name, fail] of [
        ['a network error', () => Promise.reject(new TypeError('offline'))],
        ['a 500', () => Promise.resolve(new Response('', { status: 500 }))],
    ] as const)
        it(`SPOILERS-85: ${name} once: no picture, then the retry draws it`, async () => {
            vi.useFakeTimers();
            let calls = 0;
            const { r } = await draw({
                flags: { a: true },
                fetch: () =>
                    ++calls === 1 ? fail() : Promise.resolve(new Response(SVG(), { status: 200 })),
            });
            await act(async () => {
                await vi.advanceTimersByTimeAsync(10);
            });
            expect(r.container.querySelector('.guide-next .step-pic')).toBeNull();
            await act(async () => {
                await vi.advanceTimersByTimeAsync(1500);
            });
            expect(cells(r, '.guide-next')).toEqual(['a']);
        });
});
