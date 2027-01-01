import { act, type ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MapLayer, Position3D } from '@mabelguide/sdk';
import { mapPanelProps } from '../testing/mapPanelProps.js';
import { oneLayerMap, pin, pos, state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { MapPanel } from './MapPanel.js';

/* MAP-633, MAP-43 through the real Map: when it opens close to the player, whose the view is after
 * that, and where the zoom button's taps go. Four floors: `wide`, 50 small rooms in a row, `mid`, 33 half as
 * large again, `small`, of two large ones, and `unnamed`, drawn with no rooms named. */

const ROOM = 16;
const WIDE = Array.from(
    { length: 50 },
    (_, i) => `<path data-cell="r${i}" d="M${i * ROOM} 80h16v16h-16Z"/>`,
);
const SMALL = [
    '<path data-cell="r0" d="M0 0h400v200h-400Z"/>',
    '<path data-cell="r1" d="M400 0h400v200h-400Z"/>',
];
const MID = Array.from(
    { length: 33 },
    (_, i) => `<path data-cell="r${i}" d="M${i * 24} 80h24v24h-24Z"/>`,
);
const UNNAMED = ['<path d="M0 0h800v200h-800Z"/>'];
const SHAPES: [string, string[]][] = [
    ['unnamed', UNNAMED],
    ['mid', MID],
];
const svg = (cells: string[]) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 200"><g fill="#5b6466">${cells.join('')}</g></svg>`;

const floor = (id: string, yRange: [number, number]): MapLayer => {
    const [layer] = oneLayerMap([pin('chest', { world: [40, 5, 88] })], id).layers;
    if (!layer) throw new Error('no layer');
    return {
        ...layer,
        name: id,
        svg: `${id}.svg`,
        yRange,
        affine: [1, 0, 0, 0, 1, 0],
        exploredWhen: Object.fromEntries(
            Array.from({ length: 50 }, (_, i) => [`r${i}`, { flag: 'seen' }]),
        ),
    };
};
const MAP = {
    viewBox: [800, 200] as [number, number],
    hysteresisMs: 0,
    layers: [
        floor('wide', [0, 10]),
        floor('small', [100, 110]),
        floor('unnamed', [200, 210]),
        floor('mid', [300, 310]),
    ],
};
const ON_WIDE = pos(408, 5, 88);
const FURTHER_ON_WIDE = pos(600, 5, 88);
const ON_MID = pos(408, 305, 88);
const ON_SMALL = pos(200, 105, 100);
const ON_UNNAMED = pos(200, 205, 100);

/* where the wide floor opens on an iPad and a phone: its rooms are 23 and 7 px wide shown whole */
const OPENS = 2;
const OPENS_ON_PHONE = 8;
/* what Follow zooms to on a floor that opens whole */
const FOLLOWED = 2;

/** The player's own zoom: the + key on the Map, or −. */
const pressZoom = (root: HTMLElement, key = '+') =>
    act(() => {
        root.querySelector('.map-stage')?.dispatchEvent(
            new KeyboardEvent('keydown', { key, bubbles: true }),
        );
    });

/** A drag of the Map, 60 px to the left. */
const drag = (root: HTMLElement) =>
    act(() => {
        const at = (x: number) => ({ clientX: x, clientY: 200, bubbles: true });
        root.querySelector('.map-stage')?.dispatchEvent(new MouseEvent('mousedown', at(300)));
        for (const x of [290, 270, 240])
            window.dispatchEvent(new MouseEvent('mousemove', { ...at(x), buttons: 1 }));
        window.dispatchEvent(new MouseEvent('mouseup', at(240)));
    });

const wheel = (root: HTMLElement, deltaY: number) =>
    act(() => {
        root.querySelector('.map-stage')?.dispatchEvent(
            new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true }),
        );
    });

/** Two fingers from `from` px apart to `to`. */
const pinch = (root: HTMLElement, from: number, to: number) =>
    act(() => {
        const stage = root.querySelector('.map-stage');
        const touch = (type: string, apart: number | null) => {
            const x = (by: number) => ({ clientX: 300 + by, clientY: 200 });
            const touches = apart === null ? [] : [x(-apart / 2), x(apart / 2)];
            const event = new Event(type, { bubbles: true, cancelable: true });
            stage?.dispatchEvent(Object.assign(event, { touches, changedTouches: touches }));
        };
        touch('touchstart', from);
        touch('touchmove', from);
        touch('touchmove', to);
        touch('touchend', null);
    });

const memo = (): NonNullable<ComponentProps<typeof MapPanel>['followMemo']> => ({
    now: { current: false },
    press: { current: null },
    level: { current: null },
    game: { current: null },
    resume: { current: false },
    layer: { current: null },
});

type Over = Partial<ComponentProps<typeof MapPanel>> & { at: Position3D | null };

describe('MAP-633: the Map opens close to the player', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string) => {
                if (url.includes('unsent')) return new Promise(() => undefined);
                if (url.includes('late'))
                    return new Promise(done => {
                        sendLate = () => done(new Response(svg(WIDE)));
                    });
                return Promise.resolve(
                    url.includes('.svg')
                        ? new Response(
                              svg(
                                  url.includes('wide')
                                      ? WIDE
                                      : (SHAPES.find(([id]) => url.includes(id))?.[1] ?? SMALL),
                              ),
                          )
                        : new Response('', { status: 404 }),
                );
            }),
        );
        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1180);
        vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(820);
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    let sendLate: () => void = () => undefined;
    const positionRef: { current: Position3D | null } = { current: null };
    const element = ({ at, ...over }: Over) => {
        positionRef.current = at;
        const gameState = state({ position: at, flags: { seen: true } });
        return underSpoilers(
            <MapPanel
                {...mapPanelProps({
                    mapConfig: MAP,
                    gameState,
                    positionRef,
                    ...(at && { yCoord: at.y }),
                    ...over,
                })}
            />,
            scopeAt('all', { state: gameState }),
        );
    };
    const settle = () => act(() => new Promise<void>(done => setTimeout(done, 20)));

    async function turnTo(width: number, height: number) {
        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width);
        vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(height);
        act(() => void window.dispatchEvent(new Event('resize')));
        await settle();
    }

    async function open(over: Over) {
        const r = render(element(over));
        await settle();
        const readout = () =>
            r.container.querySelector<HTMLElement>('[aria-label$="back to the whole map"]');
        return {
            r,
            go: async (next: Over) => {
                r.rerender(element(next));
                await settle();
            },
            /** the zoom the tools say, a whole number; 1 with no readout */
            zoom: () => Number.parseFloat(readout()?.textContent ?? '1'),
            drawnPx: () =>
                Number.parseFloat(
                    r.container.querySelector<HTMLElement>('.map-viewport')?.style.width ?? '',
                ),
            /** how far the spot at `u` of the drawing's 800 is from the middle of an iPad's page, in px */
            offMiddle: (u: number) => {
                const { left, width } =
                    r.container.querySelector<HTMLElement>('.map-viewport')?.style ?? {};
                const px =
                    Number.parseFloat(left ?? '') + (u / 800) * Number.parseFloat(width ?? '');
                return Math.abs(px - 1180 / 2);
            },
            following: () => r.button('Follow')?.classList.contains('active') === true,
            whole: () => r.click(readout() ?? undefined),
            tap: () => r.click(r.container.querySelector<HTMLElement>('.map-zoom') ?? undefined),
            step: () => r.container.querySelector('.map-zoom')?.getAttribute('aria-label'),
        };
    }

    it('on a wide floor: close, with Follow on; one press shows the whole of it', async () => {
        const map = await open({ at: ON_WIDE });
        expect(map.zoom()).toBe(OPENS);
        expect(map.following()).toBe(true);
        map.whole();
        expect([map.zoom(), map.following()]).toEqual([1, false]);
        /* and it stays whole as they walk */
        await map.go({ at: FURTHER_ON_WIDE });
        expect(map.zoom()).toBe(1);
    });

    it('on a floor whose rooms fit the page: whole, Follow off', async () => {
        const map = await open({ at: ON_SMALL });
        expect([map.zoom(), map.following()]).toEqual([1, false]);
    });

    it('waits for the game to say where the player is', async () => {
        const map = await open({ at: null });
        expect(map.zoom()).toBe(1);
        await map.go({ at: ON_WIDE });
        expect(map.zoom()).toBe(OPENS);
    });

    it('a view changed before that is the player’s and stays', async () => {
        const map = await open({ at: null });
        map.tap();
        const theirs = map.zoom();
        expect(theirs).toBeGreaterThan(1);
        await map.go({ at: ON_WIDE });
        expect([map.zoom(), map.following()]).toEqual([theirs, false]);
    });

    it('each floor they come onto opens as that floor does', async () => {
        const map = await open({ at: ON_WIDE });
        await map.go({ at: ON_SMALL });
        expect([map.zoom(), map.following()]).toEqual([1, false]);
        await map.go({ at: ON_WIDE });
        expect([map.zoom(), map.following()]).toEqual([OPENS, true]);
    });

    it('Follow pressed by the player stays on from floor to floor', async () => {
        const map = await open({ at: ON_SMALL });
        map.r.click(map.r.button('Follow'));
        expect(map.following()).toBe(true);
        await map.go({ at: ON_WIDE });
        expect(map.following()).toBe(true);
        expect(map.zoom()).toBe(OPENS);
        /* at Follow's own zoom there, not the wide floor's */
        await map.go({ at: ON_SMALL });
        expect([map.zoom(), map.following()]).toEqual([FOLLOWED, true]);
    });

    it('Follow pressed stays on into a new place', async () => {
        const map = await open({ at: ON_WIDE });
        map.r.click(map.r.button('Follow'));
        map.r.click(map.r.button('Follow'));
        await map.go({ at: ON_SMALL, locationId: 'elsewhere' });
        expect([map.zoom(), map.following()]).toEqual([FOLLOWED, true]);
    });

    it('until the new place’s drawing comes it is whole, or followed where Follow was pressed', async () => {
        /* a place of its own, whose drawing the PC never sends */
        const mapConfig = { ...MAP, layers: [floor('unsent', [100, 110])] };
        const next = { at: ON_SMALL, mapConfig, locationId: 'unsent' };
        const map = await open({ at: ON_WIDE });
        await map.go(next);
        expect([map.zoom(), map.following()]).toEqual([1, false]);
        const asked = await open({ at: ON_WIDE });
        asked.r.click(asked.r.button('Follow'));
        asked.r.click(asked.r.button('Follow'));
        await asked.go(next);
        expect([asked.zoom(), asked.following()]).toEqual([FOLLOWED, true]);
    });

    it('back from another place’s map, the Follow put back is no press of the player’s', async () => {
        const followMemo = memo();
        const map = await open({ at: ON_WIDE, followMemo });
        const opened = map.zoom();
        const viewing = { hereName: 'Here', onFollow: () => undefined };
        await map.go({ at: null, followMemo, locationId: 'far', viewing });
        expect([map.zoom(), map.following()]).toEqual([1, false]);
        followMemo.resume.current = true;
        await map.go({ at: ON_WIDE, followMemo });
        expect([map.zoom(), map.following()]).toEqual([opened, true]);
        await map.go({ at: ON_SMALL, followMemo, locationId: 'next' });
        expect([map.zoom(), map.following()]).toEqual([1, false]);
    });

    it('Follow put back on a floor that opens whole stays on, though the player’s spot comes late', async () => {
        const followMemo = memo();
        const map = await open({ at: ON_SMALL, followMemo });
        const viewing = { hereName: 'Here', onFollow: () => undefined };
        await map.go({ at: null, followMemo, locationId: 'far', viewing });
        followMemo.resume.current = true;
        await map.go({ at: pos(5000, 105, 100), followMemo });
        expect([map.zoom(), map.following()]).toEqual([FOLLOWED, true]);
        await map.go({ at: ON_SMALL, followMemo });
        expect([map.zoom(), map.following()]).toEqual([FOLLOWED, true]);
    });

    it('Follow pressed on another place’s map is the player’s press', async () => {
        const followMemo = memo();
        const onFollow = vi.fn();
        const map = await open({ at: null, followMemo, viewing: { hereName: 'Here', onFollow } });
        map.r.click(map.r.button('Follow'));
        expect(onFollow).toHaveBeenCalledOnce();
        followMemo.resume.current = true;
        await map.go({ at: ON_SMALL, followMemo, locationId: 'home' });
        await map.go({ at: ON_SMALL, followMemo, locationId: 'next' });
        expect([map.zoom(), map.following()]).toEqual([FOLLOWED, true]);
    });

    it('back from a shared floor too', async () => {
        const shared = Object.assign({ ...floor('world', [900, 910]) }, { shared: true });
        const mapConfig = { ...MAP, layers: [...MAP.layers, shared] };
        const map = await open({ at: ON_WIDE, mapConfig });
        const opened = map.zoom();
        map.r.click(map.r.button('world'));
        await settle();
        expect([map.zoom(), map.following()]).toEqual([1, false]);
        map.r.click(map.r.button('wide'));
        await settle();
        expect([map.zoom(), map.following()]).toEqual([opened, true]);
        await map.go({ at: ON_SMALL, mapConfig, locationId: 'next' });
        expect([map.zoom(), map.following()]).toEqual([1, false]);
    });

    it('a first position off the floor is the last place’s: it opens close once theirs comes', async () => {
        const map = await open({ at: pos(5000, 5, 88) });
        expect(map.zoom()).toBe(1);
        await map.go({ at: ON_WIDE });
        expect(map.zoom()).toBe(OPENS);
        expect(map.following()).toBe(true);
    });

    it('opened with Follow off, the view is the Map’s own: the next floor opens as it does', async () => {
        const followMemo = memo();
        followMemo.press.current = 'off';
        const map = await open({ at: FURTHER_ON_WIDE, followMemo });
        expect([map.zoom(), map.following()]).toEqual([OPENS, false]);
        await map.go({ at: ON_SMALL, followMemo });
        expect([map.zoom(), map.following()]).toEqual([1, false]);
    });

    it('a page turned on its side opens the floor again, unless the player has changed the view', async () => {
        const map = await open({ at: ON_WIDE });
        await turnTo(390, 740);
        expect([map.zoom(), map.following()]).toEqual([OPENS_ON_PHONE, true]);
        await turnTo(1180, 820);
        expect([map.zoom(), map.following()]).toEqual([OPENS, true]);
        drag(map.r.container);
        await turnTo(390, 740);
        expect([map.zoom(), map.following()]).toEqual([OPENS, false]);
    });

    it.each([
        ['a phone', 390, 740],
        ['a phone on its side', 844, 390],
        ['an iPad', 820, 1180],
        ['an iPad on its side', 1180, 820],
        ['a laptop', 1440, 900],
        ['a TV', 1920, 1080],
    ])('MAP-634: on %s the last tap is 8 times, and says so', async (_, width, height) => {
        await turnTo(width, height);
        const map = await open({ at: ON_WIDE });
        map.whole();
        const whole = map.drawnPx();
        for (const _level of [2, 3, 5, 8]) map.tap();
        expect(map.drawnPx() / whole).toBeCloseTo(8, 2);
        expect([map.zoom(), map.step()]).toEqual([8, 'Zoom: step 5 of 5']);
    });

    it('Follow pressed on the whole of a wide floor goes as close as it opens', async () => {
        const map = await open({ at: ON_WIDE });
        const opened = map.zoom();
        map.whole();
        map.r.click(map.r.button('Follow'));
        expect([map.zoom(), map.following()]).toEqual([opened, true]);
    });

    it('a drag before the new floor’s drawing has come stays', async () => {
        const mapConfig = { ...MAP, layers: [...MAP.layers, floor('late', [400, 410])] };
        const map = await open({ at: ON_WIDE, mapConfig });
        /* the view they arrive with was theirs on the floor before */
        drag(map.r.container);
        await map.go({ at: pos(408, 405, 88), mapConfig });
        drag(map.r.container);
        const dragged = map.offMiddle(408);
        expect(dragged).toBeGreaterThan(50);
        sendLate();
        await settle();
        expect(map.following()).toBe(false);
        expect(map.offMiddle(408)).toBeCloseTo(dragged, 0);
    });

    it.each([false, true])(
        'a floor picked by hand and dragged leaves the player’s own to open anew (that one dragged before: %s)',
        async draggedBefore => {
            const map = await open({ at: ON_WIDE });
            if (draggedBefore) drag(map.r.container);
            map.r.click(map.r.button('small'));
            await settle();
            drag(map.r.container);
            map.r.click(map.r.button('wide'));
            await settle();
            expect([map.zoom(), map.following()]).toEqual([OPENS, true]);
            expect(map.offMiddle(408)).toBeLessThan(2);
        },
    );

    it('a new place opens afresh, whatever the last one was left at', async () => {
        const map = await open({ at: ON_WIDE });
        const opened = map.zoom();
        map.whole();
        await map.go({ at: ON_WIDE, locationId: 'elsewhere' });
        expect([map.zoom(), map.following()]).toEqual([opened, true]);
        await map.go({ at: ON_SMALL, locationId: 'third' });
        expect([map.zoom(), map.following()]).toEqual([1, false]);
    });

    it('another place’s map, looked at from here, opens whole', async () => {
        const map = await open({
            at: ON_WIDE,
            viewing: { hereName: 'Here', onFollow: () => undefined },
        });
        expect([map.zoom(), map.following()]).toEqual([1, false]);
    });

    it('a spot the Map was opened to show stays shown', async () => {
        const target = { landmarkId: 'chest', label: 'Chest' };
        const map = await open({ at: ON_WIDE, spotlight: { target, seq: 1 } });
        expect(map.following()).toBe(false);
        const shown = map.drawnPx();
        map.whole();
        expect(shown / map.drawnPx()).toBeCloseTo(2.1, 2);
    });

    it('with no spot of the player’s on the floor it opens whole', async () => {
        const map = await open({ at: pos(5000, 5, 88) });
        expect([map.zoom(), map.following()]).toEqual([1, false]);
    });

    it('MAP-43: each tap is a level closer on the player, and after the last the whole floor', async () => {
        await turnTo(1000, 820);
        const map = await open({ at: ON_SMALL });
        const seen = [1, 2, 3, 4, 5].map(() => {
            map.tap();
            return [map.zoom(), map.step(), map.following()];
        });
        expect(seen).toEqual([
            [2, 'Zoom: step 2 of 5', true],
            [3, 'Zoom: step 3 of 5', true],
            [5, 'Zoom: step 4 of 5', true],
            [8, 'Zoom: step 5 of 5', true],
            [1, 'Zoom: step 1 of 5', false],
        ]);
    });

    describe('MAP-43: the level the player chose', () => {
        const visiting = { hereName: 'Here', onFollow: () => undefined };

        it('is kept over three places in a row, whatever their rooms, and the floors of each', async () => {
            const map = await open({ at: ON_WIDE });
            map.tap();
            const chosen = [3, true];
            expect([map.zoom(), map.following()]).toEqual(chosen);
            for (const [locationId, at] of [
                ['large-rooms', ON_SMALL],
                ['no-rooms', ON_UNNAMED],
                ['small-rooms', ON_WIDE],
            ] as const) {
                await map.go({ at, locationId });
                expect([map.zoom(), map.following()]).toEqual(chosen);
            }
            for (const at of [ON_SMALL, ON_UNNAMED, ON_MID]) {
                await map.go({ at, locationId: 'small-rooms' });
                expect([map.zoom(), map.following()]).toEqual(chosen);
            }
        });

        it('is there before the new place’s drawing; a floor the player has no spot on is whole', async () => {
            const mapConfig = { ...MAP, layers: [floor('unsent', [100, 110])] };
            const map = await open({ at: ON_WIDE });
            map.tap();
            await map.go({ at: ON_SMALL, mapConfig, locationId: 'unsent' });
            expect(map.zoom()).toBe(3);
            await map.go({ at: pos(5000, 5, 88), locationId: 'not-placed' });
            expect([map.zoom(), map.following()]).toEqual([1, false]);
            await map.go({ at: ON_WIDE, locationId: 'not-placed' });
            expect([map.zoom(), map.following()]).toEqual([3, true]);
        });

        it('whole is a choice too, which a press of Follow ends', async () => {
            const map = await open({ at: ON_WIDE });
            for (const _ of [3, 5, 8, 1]) map.tap();
            await map.go({ at: ON_WIDE, locationId: 'next' });
            expect([map.zoom(), map.following()]).toEqual([1, false]);
            map.r.click(map.r.button('Follow'));
            expect([map.zoom(), map.following()]).toEqual([OPENS, true]);
            await map.go({ at: ON_WIDE, locationId: 'third' });
            expect([map.zoom(), map.following()]).toEqual([OPENS, true]);
        });

        it('a choice of the whole floor ends with Follow pressed on another place’s map too', async () => {
            const followMemo = memo();
            const map = await open({ at: ON_WIDE, followMemo });
            for (const _ of [3, 5, 8, 1]) map.tap();
            const viewing = { hereName: 'Here', onFollow: () => undefined };
            await map.go({ at: null, followMemo, locationId: 'far', viewing });
            map.r.click(map.r.button('Follow'));
            followMemo.resume.current = true;
            await map.go({ at: ON_WIDE, followMemo });
            expect([map.zoom(), map.following()]).toEqual([OPENS, true]);
            await map.go({ at: ON_MID, followMemo });
            expect([map.zoom(), map.following()]).toEqual([OPENS, true]);
        });

        it.each([
            ['the wheel', (el: HTMLElement) => wheel(el, -100)],
            ['a pinch', (el: HTMLElement) => pinch(el, 100, 150)],
            ['the + key', (el: HTMLElement) => pressZoom(el)],
            ['a drag', (el: HTMLElement) => drag(el)],
        ])('is not changed by %s: the next floor and place open at it', async (_, byHand) => {
            const map = await open({ at: ON_WIDE });
            byHand(map.r.container);
            /* none chosen yet: as the floor opens */
            await map.go({ at: ON_MID });
            expect([map.zoom(), map.following()]).toEqual([OPENS, true]);
            map.tap();
            byHand(map.r.container);
            await map.go({ at: ON_SMALL });
            expect([map.zoom(), map.following()]).toEqual([3, true]);
            byHand(map.r.container);
            await map.go({ at: ON_WIDE, locationId: 'next' });
            expect([map.zoom(), map.following()]).toEqual([3, true]);
        });

        it('with Follow turned off stays, on the player, with Follow off', async () => {
            const map = await open({ at: ON_WIDE });
            map.tap();
            map.r.click(map.r.button('Follow'));
            await map.go({ at: ON_SMALL, locationId: 'next' });
            expect([map.zoom(), map.following()]).toEqual([3, false]);
        });

        it('another place’s map opens whole, a tap there chooses nothing, and back here it is as it was', async () => {
            const followMemo = memo();
            const map = await open({ at: ON_WIDE, followMemo });
            map.tap();
            await map.go({ at: null, followMemo, locationId: 'far', viewing: visiting });
            expect([map.zoom(), map.following()]).toEqual([1, false]);
            for (const _ of [2, 3, 5]) map.tap();
            expect(map.zoom()).toBe(5);
            followMemo.resume.current = true;
            await map.go({ at: ON_WIDE, followMemo });
            expect([map.zoom(), map.following()]).toEqual([3, true]);
        });

        it('a shared floor is shown whole, and back from it the level is there, Follow on or off', async () => {
            const shared = Object.assign({ ...floor('world', [900, 910]) }, { shared: true });
            const mapConfig = { ...MAP, layers: [...MAP.layers, shared] };
            for (const following of [true, false]) {
                const map = await open({ at: ON_WIDE, mapConfig });
                map.tap();
                if (!following) map.r.click(map.r.button('Follow'));
                map.r.click(map.r.button('world'));
                await settle();
                expect([map.zoom(), map.following()]).toEqual([1, false]);
                map.r.click(map.r.button('wide'));
                await settle();
                expect([map.zoom(), map.following()]).toEqual([3, following]);
            }
        });

        it('a floor picked by hand is shown at it', async () => {
            const map = await open({ at: ON_WIDE });
            map.tap();
            map.r.click(map.r.button('small'));
            await settle();
            expect(map.zoom()).toBe(3);
        });

        it('a floor picked by hand is shown at it from a shared floor, a pinch and with Follow on too', async () => {
            const shared = Object.assign({ ...floor('world', [900, 910]) }, { shared: true });
            const mapConfig = { ...MAP, layers: [...MAP.layers, shared] };
            const map = await open({ at: ON_WIDE, mapConfig });
            map.tap();
            const pick = async (name: string) => {
                map.r.click(map.r.button(name));
                await settle();
                return map.zoom();
            };
            expect(await pick('world')).toBe(1);
            expect(await pick('small')).toBe(3);
            pinch(map.r.container, 100, 200);
            expect(map.zoom()).toBe(6);
            expect(await pick('mid')).toBe(3);
            expect(await pick('wide')).toBe(3);
            expect(map.following()).toBe(true);
            pinch(map.r.container, 100, 200);
            expect(await pick('small')).toBe(3);
        });

        it('MAP-337: a floor opened on the player stays on them once the fade is over', async () => {
            const map = await open({ at: ON_WIDE });
            map.tap();
            map.r.click(map.r.button('Follow'));
            /* its one pin is at 40, and they stand at 408 */
            await map.go({ at: ON_MID });
            expect(map.offMiddle(408)).toBeLessThan(2);
            await act(() => new Promise<void>(done => setTimeout(done, 600)));
            expect([map.zoom(), map.following()]).toEqual([3, false]);
            expect(map.offMiddle(408)).toBeLessThan(2);
        });

        it('is kept over a change of tab, and goes with its game', async () => {
            const followMemo = memo();
            const map = await open({ at: ON_WIDE, followMemo, gameId: 'one' });
            map.tap();
            map.r.unmount();
            const again = await open({ at: ON_SMALL, followMemo, gameId: 'one' });
            expect([again.zoom(), again.following()]).toEqual([3, true]);
            await again.go({ at: null, followMemo, gameId: null });
            await again.go({ at: ON_SMALL, followMemo, gameId: 'one' });
            expect(again.zoom()).toBe(3);
            await again.go({ at: ON_SMALL, followMemo, gameId: 'two' });
            expect([again.zoom(), again.following()]).toEqual([1, false]);
        });

        it('a spot another screen asks for comes before it, until the next floor', async () => {
            const followMemo = memo();
            const target = { landmarkId: 'chest', label: 'Chest' };
            const spotlight = { target, seq: 1 };
            followMemo.level.current = 1;
            const map = await open({ at: ON_WIDE, followMemo, spotlight });
            expect(map.following()).toBe(false);
            const shown = map.drawnPx();
            await map.go({ at: ON_MID, followMemo, spotlight });
            expect(map.zoom()).toBe(1);
            expect(shown / map.drawnPx()).toBeCloseTo(2.1, 2);
        });
    });

    it('MAP-43: with Follow turned off, a tap stays where the Map is and leaves it off', async () => {
        const map = await open({ at: ON_WIDE });
        map.r.click(map.r.button('Follow'));
        expect(map.following()).toBe(false);
        map.tap();
        expect([map.step(), map.following()]).toEqual(['Zoom: step 3 of 5', false]);
    });

    it('MAP-43: on another place’s map a tap never follows', async () => {
        const map = await open({
            at: ON_WIDE,
            viewing: { hereName: 'Here', onFollow: () => undefined },
        });
        map.tap();
        expect(map.zoom()).toBeGreaterThan(1);
        expect(map.following()).toBe(false);
    });

    it('MAP-633: Follow turned off by the player stays off where the Map next opens, on another tab too', async () => {
        const followMemo = memo();
        const map = await open({ at: ON_WIDE, followMemo });
        const opened = map.zoom();
        map.r.click(map.r.button('Follow'));
        await map.go({ at: ON_WIDE, followMemo, locationId: 'elsewhere' });
        expect([map.zoom(), map.following()]).toEqual([opened, false]);
        map.r.unmount();
        const again = await open({ at: ON_WIDE, followMemo });
        expect([again.zoom(), again.following()]).toEqual([opened, false]);
        /* the one way it comes on by itself: a tap in from the whole map */
        again.whole();
        again.tap();
        expect(again.following()).toBe(true);
        expect(followMemo.press.current).toBeNull();
    });

    it('MAP-499: shown their own place again, the player has Follow on, though they had it off', async () => {
        const followMemo = memo();
        const map = await open({ at: ON_WIDE, followMemo });
        const opened = map.zoom();
        map.r.click(map.r.button('Follow'));
        const viewing = { hereName: 'Here', onFollow: () => undefined };
        await map.go({ at: null, followMemo, locationId: 'far', viewing });
        followMemo.resume.current = true;
        await map.go({ at: ON_WIDE, followMemo });
        expect([map.zoom(), map.following()]).toEqual([opened, true]);
    });

    it('Follow pressed where the floor is already that close is at Follow’s own zoom on the next', async () => {
        const map = await open({ at: ON_WIDE });
        map.r.click(map.r.button('Follow'));
        map.r.click(map.r.button('Follow'));
        await map.go({ at: ON_SMALL });
        expect([map.zoom(), map.following()]).toEqual([FOLLOWED, true]);
    });

    it('Follow pressed after a zoom by hand keeps that zoom, and the next floor opens as it does', async () => {
        const map = await open({ at: ON_WIDE });
        map.r.click(map.r.button('Follow'));
        pressZoom(map.r.container);
        const theirs = map.zoom();
        expect(theirs).toBeGreaterThan(OPENS);
        map.r.click(map.r.button('Follow'));
        expect([map.zoom(), map.following()]).toEqual([theirs, true]);
        await map.go({ at: ON_MID });
        expect([map.zoom(), map.following()]).toEqual([OPENS, true]);
    });

    it('with Follow off, a little less height or width leaves the view where it is; a turn opens again', async () => {
        const followMemo = memo();
        followMemo.press.current = 'off';
        const map = await open({ at: ON_WIDE, followMemo });
        const left = () =>
            Number.parseFloat(
                map.r.container.querySelector<HTMLElement>('.map-viewport')?.style.left ?? '',
            );
        const before = left();
        await map.go({ at: FURTHER_ON_WIDE, followMemo });
        expect(left()).toBe(before);
        await turnTo(1180, 780);
        expect(left()).toBeCloseTo(before, 0);
        /* the middle of the page moves by half of what went */
        await turnTo(1160, 780);
        expect(Math.abs(left() - before)).toBeLessThan(100);
        await turnTo(390, 740);
        expect(map.zoom()).toBe(OPENS_ON_PHONE);
    });

    it('MAP-633: Follow pressed on stays on over a change of tab, where the floor opens whole too', async () => {
        const followMemo = memo();
        const map = await open({ at: ON_SMALL, followMemo });
        map.r.click(map.r.button('Follow'));
        map.r.unmount();
        const again = await open({ at: ON_SMALL, followMemo });
        expect([again.zoom(), again.following()]).toEqual([FOLLOWED, true]);
        /* a spot the Map is opened to show comes first */
        again.r.unmount();
        const target = { landmarkId: 'chest', label: 'Chest' };
        const shown = await open({ at: ON_SMALL, followMemo, spotlight: { target, seq: 1 } });
        expect(shown.following()).toBe(false);
        /* they left it: Follow had ended with that */
        shown.r.unmount();
        const last = await open({ at: ON_SMALL, followMemo });
        expect([last.zoom(), last.following()]).toEqual([1, false]);
    });

    it('a place passed through before its drawing came: back in the last one, that opens again', async () => {
        const mapConfig = { ...MAP, layers: [floor('unsent', [100, 110])] };
        const map = await open({ at: ON_WIDE });
        const opened = map.zoom();
        await map.go({ at: ON_SMALL, mapConfig, locationId: 'passed' });
        await map.go({ at: ON_WIDE });
        expect([map.zoom(), map.following()]).toEqual([opened, true]);
    });

    it('a press of Follow goes with its game: another opens as the Map does, and the same one keeps it', async () => {
        const followMemo = memo();
        const map = await open({ at: ON_WIDE, followMemo, gameId: 'one' });
        const opened = map.zoom();
        map.r.click(map.r.button('Follow'));
        /* stopped and started again */
        await map.go({ at: null, followMemo, gameId: null });
        await map.go({ at: ON_WIDE, followMemo, gameId: 'one' });
        expect([map.zoom(), map.following()]).toEqual([opened, false]);
        await map.go({ at: ON_WIDE, followMemo, gameId: 'two' });
        expect([map.zoom(), map.following()]).toEqual([opened, true]);
        map.r.click(map.r.button('Follow'));
        map.r.click(map.r.button('Follow'));
        /* on, too, and from another tab */
        map.r.unmount();
        const next = await open({ at: ON_SMALL, followMemo, gameId: 'three' });
        expect([next.zoom(), next.following()]).toEqual([1, false]);
    });

    it.each([
        ['the floor of smaller rooms to that of larger', ON_WIDE, ON_MID],
        ['the floor of larger rooms to that of smaller', ON_MID, ON_WIDE],
    ])('Follow pressed after a drag, from %s: as close as it opens', async (_way, from, to) => {
        await turnTo(390, 740);
        const fresh = (await open({ at: to })).zoom();
        const map = await open({ at: from });
        const opened = map.zoom();
        expect(opened).not.toBe(fresh);
        drag(map.r.container);
        expect([map.zoom(), map.following()]).toEqual([opened, false]);
        map.r.click(map.r.button('Follow'));
        await map.go({ at: to });
        expect([map.zoom(), map.following()]).toEqual([fresh, true]);
    });

    it.each([
        ['the wheel', (el: HTMLElement) => [-100, 100, 100].forEach(by => wheel(el, by))],
        ['a pinch', (el: HTMLElement) => (pinch(el, 100, 150), pinch(el, 150, 50))],
    ])(
        'zoomed in and out again with %s before the player’s spot came: theirs, and whole',
        async (_, zoom) => {
            const map = await open({ at: null });
            zoom(map.r.container);
            expect(map.zoom()).toBe(1);
            await map.go({ at: ON_WIDE });
            expect([map.zoom(), map.following()]).toEqual([1, false]);
        },
    );

    it('a zoom out of a map already whole changes nothing: it still opens close', async () => {
        const map = await open({ at: null });
        wheel(map.r.container, 100);
        pinch(map.r.container, 100, 50);
        pressZoom(map.r.container, '-');
        await map.go({ at: ON_WIDE });
        expect(map.zoom()).toBe(OPENS);
    });

    it('with Follow pressed, a page turned opens the floor again too', async () => {
        const map = await open({ at: ON_WIDE });
        map.r.click(map.r.button('Follow'));
        map.r.click(map.r.button('Follow'));
        await turnTo(390, 740);
        expect([map.zoom(), map.following()]).toEqual([OPENS_ON_PHONE, true]);
        await turnTo(1180, 820);
        expect([map.zoom(), map.following()]).toEqual([OPENS, true]);
    });

    it('a turn that hardly changes the width is one; a keyboard, which takes only height, is not', async () => {
        const followMemo = memo();
        followMemo.press.current = 'off';
        await turnTo(820, 780);
        const map = await open({ at: ON_WIDE, followMemo });
        const left = () =>
            Number.parseFloat(
                map.r.container.querySelector<HTMLElement>('.map-viewport')?.style.left ?? '',
            );
        await map.go({ at: FURTHER_ON_WIDE, followMemo });
        const before = left();
        await turnTo(780, 820);
        expect(left()).toBeLessThan(before - 300);
        const upright = left();
        await map.go({ at: ON_WIDE, followMemo });
        await turnTo(780, 400);
        expect(left()).toBeCloseTo(upright, 0);
    });
});
