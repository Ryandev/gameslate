import type { MapLayer, SpoilerLevel, Walkthrough as WalkthroughData } from '@mabelguide/sdk';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cellMap, state } from '../testing/fixtures.js';
import { stubGuide } from '../testing/guide.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { Walkthrough } from './Walkthrough.js';
import type { StepArt } from './step-art.js';

/* SPOILERS-85: a floor that holds cells back is drawn on the Next card by the cells the Map draws */

const wt: WalkthroughData = {
    chapters: [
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
            ],
        },
    ],
};

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
<rect data-cell="a" x="0" y="0" width="50" height="100" fill="#aaa"/>
<rect data-cell="b" x="50" y="0" width="50" height="100" fill="#bbb"/></svg>`;

const baseLayer = (): MapLayer => {
    const [layer] = cellMap([], ['a', 'b']).layers;
    if (!layer) throw new Error('no layer');
    return layer;
};

const artOf = (layer: MapLayer, pinCell?: string): StepArt => ({
    place: {
        url: '/place.png',
        at: { fu: 0.7, fv: 0.5 },
        cells: {
            layer,
            planUrl: '/plan.svg',
            viewBox: [100, 100],
            state: null,
            ...(pinCell ? { pinCell } : {}),
        },
    },
    subjects: [],
});

const settle = () => act(async () => new Promise(r => setTimeout(r, 0)));
const fetched: string[] = [];

async function draw(o: {
    level: SpoilerLevel;
    flags?: Record<string, boolean>;
    layer?: MapLayer;
    pinCell?: string;
}) {
    const s = state({ flags: { a: false, b: false, ...o.flags } });
    vi.stubGlobal('fetch', (url: string) => {
        fetched.push(url);
        return Promise.resolve(new Response(SVG, { status: 200 }));
    });
    const art = artOf(o.layer ?? baseLayer(), o.pinCell);
    const guide = stubGuide({
        stepArt: () => ({
            ...art,
            place: art.place && {
                ...art.place,
                cells: art.place.cells && { ...art.place.cells, state: s },
            },
        }),
    });
    const r = render(
        underSpoilers(
            <Walkthrough walkthrough={wt} state={s} ctx={{}} guide={guide} shuffling="plain" />,
            scopeAt(o.level, { state: s, visited: ['deku_tree'], here: 'temple' }),
        ),
    );
    await settle();
    return r;
}

const clipCells = (r: { container: HTMLElement }) =>
    [...r.container.querySelectorAll('.guide-next clipPath [data-cell]')].map(e =>
        e.getAttribute('data-cell'),
    );

afterEach(() => {
    vi.unstubAllGlobals();
    fetched.length = 0;
});

describe('SPOILERS-85: the Next card draws the cells the Map draws', () => {
    it('SPOILERS-85: only the explored cell is in the picture before Hint', async () => {
        const r = await draw({ level: 'found', flags: { a: true } });
        expect(clipCells(r)).toEqual(['a']);
        expect(r.container.querySelector('.guide-next.has-pic')).not.toBeNull();
    });

    it('SPOILERS-85: with none of the floor drawn there is no picture, no box', async () => {
        const r = await draw({ level: 'found', pinCell: 'b' });
        expect(r.container.querySelector('.guide-next .step-pic')).toBeNull();
        expect(r.container.querySelector('.guide-next.has-pic')).toBeNull();
    });

    it("SPOILERS-85: after Hint the pin's room is drawn too, the rooms round it are not", async () => {
        const r = await draw({ level: 'found', flags: {}, pinCell: 'b' });
        r.click(r.button('Hint'));
        await settle();
        expect(clipCells(r)).toEqual(['b']);
    });

    it('SPOILERS-85: after Hint a drawn room and the pin’s room are both there', async () => {
        const r = await draw({ level: 'found', flags: { a: true }, pinCell: 'b' });
        r.click(r.button('Hint'));
        await settle();
        expect(clipCells(r)).toEqual(['a', 'b']);
    });

    it('SPOILERS-85: Everything, and a floor that names no cells, draw the picture as before', async () => {
        const all = await draw({ level: 'all' });
        expect(all.container.querySelector('.guide-next img.step-pic-place')).not.toBeNull();
        expect(all.container.querySelector('.guide-next clipPath')).toBeNull();
        const { exploredWhen: _held, ...plain } = baseLayer();
        const none = await draw({ level: 'found', layer: plain });
        expect(none.container.querySelector('.guide-next img.step-pic-place')).not.toBeNull();
        expect(fetched).toEqual([]);
    });
});
