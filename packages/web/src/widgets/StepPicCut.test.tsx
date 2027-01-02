import type { MapLayer, SpoilerLevel, Walkthrough as WalkthroughData } from '@mabelguide/sdk';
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
    /** the floor's size, in its drawing's units */
    size?: number;
    /** the pin names no cell (a Castlevania relic's pin) */
    noPinCell?: boolean;
    fetch?: (url: string) => Promise<Response>;
}

const fetched: string[] = [];

function realGuide(
    s: ReturnType<typeof state>,
    layer: Layer,
    pinCell: string | undefined,
    size = 100,
) {
    const base = oneLayerMap([
        pin('pin_b', { world: [40, 0, 50], ...(pinCell === undefined ? {} : { cell: pinCell }) }),
    ]);
    const [first] = base.layers;
    if (!first) throw new Error('no layer');
    const viewBox: [number, number] = [size, size];
    const map = { ...base, viewBox, layers: [{ ...first, ...layer }] };
    return guideContext({
        catalogue: undefined,
        gameId: 'oot',
        localIcons: new Set(),
        imageExt: 'webp',
        gameState: s,
        scope: scopeAt('left'),
        manualDoneForGame: undefined,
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
    const guide = realGuide(
        s,
        o.layer ?? { exploredWhen: flag('a', 'b', 'c') },
        o.noPinCell ? undefined : 'b',
        o.size,
    );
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

    it('SPOILERS-85: a card and a trail stop whose cells are all held back keep their place as a plain space; the Next card draws none', async () => {
        const shut = {
            exploredWhen: flag('a', 'b', 'c'),
            secretWhen: flag('a', 'b', 'c'),
        };
        for (const [wide, where, variant] of [
            [true, '.step-grid', 'is-card'],
            [false, 'ol.step-trail', 'is-round'],
        ] as const) {
            const { r } = await draw({ wide, layer: shut });
            const stand = r.container.querySelectorAll(`${where} .step-pic.${variant}.is-bare`);
            expect(stand.length).toBeGreaterThan(0);
            /* a space only: nothing drawn in it */
            expect(r.container.querySelector(`${where} .step-pic svg`)).toBeNull();
            expect(r.container.querySelector(`${where} .step-pic img`)).toBeNull();
            expect(r.container.querySelector('.guide-next .step-pic')).toBeNull();
        }
    });

    it('SPOILERS-85: the stand-in is there while the drawing loads, so nothing moves when it arrives', async () => {
        let answer: (r: Response) => void = () => undefined;
        const { r } = await draw({
            wide: false,
            flags: { a: true },
            fetch: () => new Promise<Response>(resolve => (answer = resolve)),
        });
        expect(
            r.container.querySelector('ol.step-trail .step-pic.is-round.is-bare'),
        ).not.toBeNull();
        expect(r.container.querySelector('.guide-next .step-pic')).toBeNull();
        /* answered, so the request is no longer in flight for the next test */
        answer(new Response(SVG(), { status: 200 }));
        await settle();
        expect(cells(r, 'ol.step-trail')).toEqual(['a', 'b']);
    });

    it('SPOILERS-85: a drawing that fails to read leaves the stand-in on the card', async () => {
        const { r } = await draw({
            wide: true,
            fetch: () => Promise.resolve(new Response('', { status: 404 })),
        });
        expect(r.container.querySelector('.step-grid .step-pic.is-card.is-bare')).not.toBeNull();
    });
});

describe('SPOILERS-85: the drawing is asked for once, however many pictures cut by it', () => {
    it('SPOILERS-85: a done step, the trail and the Next card share one request', async () => {
        await draw({ wide: false, flags: { a: true } });
        expect(fetched.length).toBe(1);
    });
});

describe('SPOILERS-85: the spot is kept only where the pin’s own room is drawn', () => {
    it('SPOILERS-85: a pin naming no cell finds its room by its point and lifts it', async () => {
        const { r } = await draw({ wide: true, flags: { a: true }, noPinCell: true });
        const cut = r.container.querySelector<HTMLElement>('.step-grid .step-pic-cut');
        expect(cells(r, '.step-grid')).toEqual(['a', 'b']);
        expect(cut?.style.aspectRatio).toBe('100 / 100');
    });

    it('SPOILERS-85, MAP-172: a shut secret room: the rooms are drawn whole, with no ring on it', async () => {
        const { r } = await draw({
            wide: true,
            flags: { a: true },
            layer: { exploredWhen: flag('a', 'b', 'c'), secretWhen: flag('b') },
        });
        expect(cells(r, '.step-grid')).toEqual(['a']);
        expect(r.container.querySelector('.step-grid .step-pic-ring')).toBeNull();
        expect(r.container.querySelector('.step-grid .step-pic.is-whole')).not.toBeNull();
    });

    it('SPOILERS-85, MAP-580: a room the game hasn’t marked: no ring either', async () => {
        const { r } = await draw({
            wide: true,
            flags: { a: true },
            layer: { exploredWhen: flag('a', 'b', 'c'), drawnWhen: flag('b') },
        });
        expect(cells(r, '.step-grid')).toEqual(['a']);
        expect(r.container.querySelector('.step-grid .step-pic-ring')).toBeNull();
    });

    it('SPOILERS-85: a pin that names no cell takes a room the layer names, never a cell area it does not', async () => {
        /* Castlevania's drawings carry an area per square under ids the layer doesn't name; one covers the pin's point */
        const svg = SVG(
            [rect('a', 0), rect('b', 30), rect('c', 60)].join('') +
                '<g data-cell-areas="1"><rect data-cell="sq-9" x="30" y="0" width="30" height="100"/></g>',
        );
        for (const flags of [{ a: true }, { a: true, b: true }] as Record<string, boolean>[]) {
            const { r } = await draw({ wide: true, flags, noPinCell: true, svg });
            /* the pin's point lies in room b: found through b, so the view is pinned on it */
            expect(cells(r, '.step-grid')).toEqual(['a', 'b']);
            expect(
                r.container.querySelector<HTMLElement>('.step-grid .step-pic-cut')?.style
                    .aspectRatio,
            ).toBe('100 / 100');
            r.unmount();
        }
    });

    it('SPOILERS-85: a pin that names no cell and lies in no room draws the rooms whole, no ring', async () => {
        const { r } = await draw({
            wide: true,
            flags: { a: true },
            noPinCell: true,
            svg: SVG([rect('a', 0), rect('c', 60)].join('')),
        });
        expect(cells(r, '.step-grid')).toEqual(['a']);
        expect(r.container.querySelector('.step-grid .step-pic-ring')).toBeNull();
    });
});

describe('SPOILERS-85: a whole picture is fitted in its card, a pinned one keeps its shape', () => {
    const fitOf = async (
        step: typeof oldStep,
        flags: Record<string, boolean> = { a: true },
        floor: Pick<Draw, 'svg' | 'size'> = {},
    ) => {
        const { s, guide } = await draw({ flags, ...floor });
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

    const noPin = { ...oldStep, pinId: undefined as never };

    it('MISSIONS-75: no pin: all of the drawn rooms, not stretched, with no inline shape', async () => {
        const { cut, svg } = await fitOf(noPin);
        expect(cut).not.toBeNull();
        expect(cut?.style.aspectRatio).toBe('');
        expect(svg?.getAttribute('preserveAspectRatio')).toBe('xMidYMid meet');
        /* room a is x 0 to 30, y 0 to 100: with its air it is centred on 15, 50 */
        expect(svg?.getAttribute('viewBox')).toBe('-6 -6 42 112');
    });

    it('MISSIONS-75: a room held back does not shape the picture; found, it does', async () => {
        const [held, found] = [await fitOf(noPin), await fitOf(noPin, { a: true, c: true })];
        expect(held.svg?.getAttribute('viewBox')).toBe('-6 -6 42 112');
        /* a and c, x 0 to 90, with b between them left out of the picture */
        expect(found.svg?.getAttribute('viewBox')).toBe('-6 -6 102 112');
        expect(found.svg?.querySelectorAll('clipPath [data-cell="b"]')).toHaveLength(0);
    });

    it('MISSIONS-75: a room not found, added to the drawing, leaves the picture as it was, however small the found one', async () => {
        const small = '<rect data-cell="a" x="10" y="10" width="4" height="4"/>';
        const far = '<rect data-cell="c" x="900" y="700" width="90" height="90"/>';
        const alone = await fitOf(noPin, { a: true }, { size: 20, svg: SVG(small) });
        const withMore = await fitOf(noPin, { a: true }, { size: 1000, svg: SVG(small + far) });
        const box = alone.svg?.getAttribute('viewBox');
        expect(box?.split(' ').map(Number)).toEqual([9.76, 9.76, 4.48, 4.48]);
        expect(withMore.svg?.getAttribute('viewBox')).toBe(box);
    });

    it('MISSIONS-75: a found room that can’t be measured has no picture: the whole floor’s would tell its size', async () => {
        const { cut } = await fitOf(
            noPin,
            { a: true },
            { svg: SVG('<path data-cell="a" d="M0 0 Q 5 5 9 0 Z"/>' + rect('c', 60)) },
        );
        expect(cut).toBeNull();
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
        expect(r.container.querySelector('.step-pic:not(.is-unseen):not(.is-bare)')).toBeNull();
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

describe('MISSIONS-75: a floor that holds nothing back, before Show how', () => {
    const ROOM = '<path d="M20 0H70V100H20Z" fill="none"/>';
    const place = (r: { container: HTMLElement }) => ({
        pic: r.container.querySelector('.guide-next .step-pic.is-whole'),
        framed: r.container.querySelector('.guide-next svg.step-pic-place'),
        whole: r.container.querySelector('.guide-next img.step-pic-place'),
    });

    it('MISSIONS-75: the picture is fitted to what the floor’s drawing holds', async () => {
        const { r } = await draw({ layer: {}, svg: SVG(ROOM) });
        const { framed, whole } = place(r);
        expect(framed?.getAttribute('viewBox')).toBe('14 -6 62 112');
        expect(framed?.querySelector('image')?.getAttribute('width')).toBe('100');
        expect(whole).toBeNull();
    });

    it('MISSIONS-75: its box waits, empty, for the drawing, so nothing jumps', async () => {
        let answer: (r: Response) => void = () => undefined;
        const held = new Promise<Response>(resolve => (answer = resolve));
        const { r } = await draw({ layer: {}, fetch: () => held });
        const before = place(r);
        expect(before.pic).not.toBeNull();
        expect(before.framed ?? before.whole).toBeNull();
        answer(new Response(SVG(ROOM), { status: 200 }));
        await settle();
        expect(place(r).framed).not.toBeNull();
    });

    it('MISSIONS-75: a drawing that can’t be read leaves the whole picture', async () => {
        const { r } = await draw({
            layer: {},
            fetch: () => Promise.resolve(new Response('', { status: 404 })),
        });
        const { framed, whole } = place(r);
        expect(framed).toBeNull();
        expect(whole?.getAttribute('src')).toBe('/local-assets/oot/maps/f1.webp?r=r1');
    });

    it('MISSIONS-75: after Hint the picture is about the pin as before, its drawing not asked for', async () => {
        const { r } = await draw({ layer: {}, svg: SVG(ROOM) });
        fetched.length = 0;
        act(() => r.container.querySelector<HTMLElement>('.guide-hint')?.click());
        await settle();
        const pic = r.container.querySelector<HTMLElement>('.guide-next img.step-pic-place');
        expect(pic?.style.transform).toBe('translate(-40%, -40%)');
        expect(fetched).toEqual([]);
    });
});
