import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SpoilerLevel } from '@mabelguide/sdk';
import { MapPanel } from './MapPanel.js';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { render } from '../testing/render.js';
import { oneLayerMap, pin, state } from '../testing/fixtures.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import type { MapPanelProps } from './map-types.js';

/* MAP-388 to MAP-394: the pin NEXT names is marked by a second ring and a "Next: <name>" label. */

const here = state({ position: null, locationId: 'temple', flags: { seen: false } });

function mapWith(over: Partial<MapPanelProps> = {}, level: SpoilerLevel = 'all') {
    const landmarks = [
        pin('goal', { label: 'Tooth of Vlad', world: [40, 0, 40] }),
        pin('other', { label: 'Other chest', world: [70, 0, 70] }),
        pin('veiled', { label: 'Phantom Door', world: [20, 0, 20], revealWhen: { flag: 'seen' } }),
    ];
    return render(
        underSpoilers(
            <MapPanel
                {...props({
                    gameState: here,
                    mapConfig: oneLayerMap(landmarks),
                    getSpotHint: () => null,
                    ...over,
                })}
            />,
            scopeAt(level, { state: here }),
        ),
    );
}

const buttons = (c: HTMLElement) => [...c.querySelectorAll<HTMLElement>('button.map-landmark')];
const marked = (c: HTMLElement) => buttons(c).filter(b => b.classList.contains('is-next-pin'));
const tagOf = (b: HTMLElement) => b.querySelector('.landmark-tag')?.textContent;

describe('MAP-388, MAP-389: the pin NEXT names', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('marks no pin when NEXT names none', () => {
        expect(marked(mapWith().container)).toHaveLength(0);
    });

    it('rings that pin alone and labels it "Next: <name>", with no other element added', () => {
        const r = mapWith({ nextPinId: 'goal' });
        const [goal, ...rest] = marked(r.container);
        expect(rest).toHaveLength(0);
        expect(tagOf(goal!)).toBe('Next: Tooth of Vlad');
        expect(goal!.querySelectorAll('.landmark-tag')).toHaveLength(1);
        const plain = buttons(r.container).find(b => !b.classList.contains('is-next-pin'));
        expect(tagOf(plain!)).not.toMatch(/^Next/);
    });

    it('MAP-426: draws its words in parts, the name in halves for a two-line form', () => {
        const [goal] = marked(mapWith({ nextPinId: 'goal' }).container);
        const q = (c: string) => goal?.querySelector(`.landmark-tag .${c}`)?.textContent;
        expect([q('next-word'), q('next-colon'), q('next-name')]).toEqual([
            'Next',
            ': ',
            'Tooth of Vlad',
        ]);
        expect([q('next-a'), q('next-br'), q('next-b')]).toEqual(['Tooth', ' ', 'of Vlad']);
    });

    it('is not the tapped pin’s ring (MAP-372) nor a spotlight', () => {
        const goal = marked(mapWith({ nextPinId: 'goal' }).container)[0]!;
        expect(goal.classList.contains('is-open-pin')).toBe(false);
        expect(goal.classList.contains('is-spotlight')).toBe(false);
    });
});

describe('MAP-390: never inside a number', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('is drawn on its own where its neighbours are grouped, and the group goes', () => {
        const crowd = [1, 2, 3].map(i =>
            pin(`p${i}`, { label: `Pin ${i}`, world: [50 + i, 0, 50] }),
        );
        const over = { mapConfig: oneLayerMap(crowd) };
        const grouped = mapWith(over);
        expect(grouped.container.querySelector('.map-cluster')?.textContent).toBe('3');
        expect(buttons(grouped.container)).toHaveLength(0);
        const next = mapWith({ ...over, nextPinId: 'p2' });
        expect(marked(next.container)).toHaveLength(1);
        expect(tagOf(marked(next.container)[0]!)).toBe('Next: Pin 2');
        expect(next.container.querySelector('.map-cluster')).toBeNull();
    });
});

describe('MAP-392: a pin the level draws as "?"', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('is marked with "Next" alone, never its name', () => {
        const r = mapWith({ nextPinId: 'veiled' }, 'left');
        const [veiled] = marked(r.container);
        expect(veiled).toBeDefined();
        expect(tagOf(veiled!)).toBe('Next');
        expect(r.container.textContent).not.toContain('Phantom');
    });

    it('is not marked at all where the level leaves the pin out', () => {
        const r = mapWith({ nextPinId: 'veiled' }, 'found');
        expect(marked(r.container)).toHaveLength(0);
        expect(r.container.textContent).not.toContain('Next');
    });
});

describe('MAP-393: a pin the map does not have', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('marks nothing', () => {
        expect(marked(mapWith({ nextPinId: 'no_such_pin' }).container)).toHaveLength(0);
    });
});

describe('MAP-394: the switch', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it.each([
        ['absent', undefined, 1],
        ['on', true, 1],
        ['off', false, 0],
    ])('is %s: %d pin(s) marked', (_name, showNextMark, count) => {
        const r = mapWith({
            nextPinId: 'goal',
            mapOptions: { ...props().mapOptions, showNextMark },
        });
        expect(marked(r.container)).toHaveLength(count);
    });
});
