import type { GameManifest, MapLandmark } from '@mabelguide/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { packData, pin, state } from '../testing/fixtures.js';
import { pinAsShown, pinSpoilerView } from '../spoilers/pinSpoilers.js';
import { withNextGoal } from './nextMark.js';
import { render } from '../testing/render.js';
import { WAY_MANIFEST, WayMap, type PinAsked, type WayMapOptions } from '../testing/wayMap.js';

/* MAP-658 to MAP-660 (#1586), through the app's own joins: "Show on map" for a place not reached, and the
 * taps back to the player. The maintainer, playing Majora's Mask: the ranch's "exit to
 * overworld/other-maps did not work". */

const RIDER: PinAsked = { locationId: 'ranch', pinId: 'rider' };

function open(options: WayMapOptions = {}, asked = RIDER) {
    const page = render(<WayMap asked={asked} options={options} />);
    const pins = () => [...page.container.querySelectorAll<HTMLElement>('.map-landmark')];
    const named = (name: string) =>
        pins().filter(each => each.querySelector('.landmark-tag')?.textContent?.includes(name));
    return {
        ...page,
        ask: () => page.click(page.button('Show on map')),
        /** what the pin of this name says and does; undefined where none has it */
        look: (name: string) =>
            named(name).map(each => ({
                opens: each.classList.contains('opens-map'),
                gold: each.classList.contains('is-next-pin'),
                white: each.classList.contains('is-here-pin'),
                says: each.getAttribute('aria-label') ?? '',
            }))[0],
        tap: (name: string) => page.click(named(name)[0]),
        place: () =>
            page.container.querySelector('.seg-viewed')?.textContent ??
            page.container.querySelector('.map-place-caption')?.textContent,
        names: () => pins().map(each => each.querySelector('.landmark-tag')?.textContent ?? ''),
    };
}

const withPin = (placeId: string, landmark: MapLandmark): GameManifest => {
    const place = WAY_MANIFEST.locations[placeId];
    const map = place?.map && {
        ...place.map,
        layers: place.map.layers.map(layer => ({
            ...layer,
            landmarks: [...layer.landmarks, landmark],
        })),
    };
    return {
        ...WAY_MANIFEST,
        locations: { ...WAY_MANIFEST.locations, [placeId]: { ...place, map } as never },
    };
};

beforeEach(() => {
    sessionStorage.clear();
    vi.stubGlobal(
        'fetch',
        vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
    );
});
afterEach(() => {
    sessionStorage.clear();
    vi.unstubAllGlobals();
});

describe('MAP-658, MAP-659: from a place not reached, tap by tap back to the player', () => {
    it.each(['left', 'all'] as const)(
        'at "%s" every exit of the way opens and is marked',
        level => {
            const map = open({ level });
            expect(map.look('Long Road')).toMatchObject({ opens: true, gold: true, white: false });
            map.ask();
            expect(map.place()).toContain('Green Ranch');
            expect(map.look('Long Road')).toEqual({
                opens: true,
                gold: false,
                white: true,
                says: 'Exit to Long Road, the way back to you',
            });
            map.tap('Long Road');
            expect(map.place()).toContain('Long Road');
            expect(map.look('Green Ranch')).toMatchObject({
                opens: true,
                gold: true,
                white: false,
            });
            expect(map.look('Broad Field')).toEqual({
                opens: true,
                gold: false,
                white: true,
                says: 'Exit to Broad Field, the way back to you',
            });
            map.tap('Broad Field');
            expect(map.place()).toContain('Broad Field');
            expect(map.look('Long Road')).toMatchObject({ gold: true, white: false });
        },
    );

    it('at "Only what I\'ve found" nothing changes: the exits stay "?" and open nothing', () => {
        const map = open({ level: 'found' });
        expect(map.look('Long Road')).toBeUndefined();
        map.ask();
        expect(map.look('Long Road')).toBeUndefined();
        expect(map.container.querySelector('.opens-map')).toBeNull();
        expect(map.container.querySelector('.is-here-pin')).toBeNull();
    });

    it.each([
        ['left', [], ['?', '?', '?']],
        ['left', ['road'], ['?', '?', '?']],
        ['found', ['road'], []],
        ['all', [], ['Exit to Race Track', 'Silver Saddle', 'Tall Tower']],
    ] as const)(
        'at "%s", with %j reached, the road shows of its chest, its tower and its other exit: %j',
        (level, visited, shown) => {
            const map = open({ level, visited });
            map.tap('Long Road');
            expect(map.place()).toContain('Long Road');
            const others = map.names().filter(name => !/Broad Field|Green Ranch/.test(name));
            expect(others.sort()).toEqual(shown);
            expect(map.look('?')?.opens ?? false).toBe(false);
        },
    );

    it('marks no exit that names only an area of a place half way, which the way never goes through', () => {
        const back = pin('side_path', {
            kind: 'exit',
            world: [80, 0, 20],
            label: 'Side path to Long Road',
            area: 'road',
        });
        const map = open({ level: 'all', manifest: withPin('field', back) });
        expect(map.look('Exit to Long Road')).toMatchObject({ gold: true });
        expect(map.look('Side path')).toMatchObject({ gold: false });
    });

    it('shows the context line of an exit on the way, where it names nothing unseen', () => {
        const gameState = state({ locationId: 'field', flags: {} });
        const contextOf = (context: string, markedWay: boolean) => {
            const args = { level: 'left', reveals: [], state: gameState, here: 'field' } as const;
            const places = { manifest: WAY_MANIFEST, visited: new Set<string>() };
            const shown = markedWay ? { locationId: 'ranch' } : undefined;
            const scope = withNextGoal({ ...args, ...places }, packData(), true, shown);
            const gate = pin('gate', { kind: 'exit', opensPlace: 'road', area: 'road', context });
            const asked = {
                scope,
                state: gameState,
                pinRules: [],
                manualDoneForGame: undefined,
                pinCategories: undefined,
            };
            return pinSpoilerView(gate, 'field', asked) === 'shown'
                ? pinAsShown(gate, 'field', asked).context
                : 'held back';
        };
        expect(contextOf('Jump the fence.', true)).toBe('Jump the fence.');
        expect(contextOf('Leads on to Race Track.', true)).toBeUndefined();
        expect(contextOf('Jump the fence.', false)).toBe('held back');
    });

    it('leaves an exit off the way as it was: "?" and no map', () => {
        const map = open();
        expect(map.look('Low Marsh')).toBeUndefined();
        expect(map.look('?')).toMatchObject({ opens: false, gold: false });
    });

    it('keeps "?" on an exit of the way whose words name something else unseen', () => {
        const manifest = withPin(
            'ranch',
            pin('gate', {
                kind: 'exit',
                world: [60, 0, 10],
                label: 'Race Track gate, to Long Road',
                opensPlace: 'road',
            }),
        );
        const map = open({ manifest });
        map.ask();
        expect(map.look('Exit to Long Road')).toMatchObject({ opens: true });
        expect(map.names().join()).not.toContain('Race Track');
    });

    it('does not depend on the Map\'s "Next mark": with it off the way opens, with no gold ring', () => {
        const map = open({ markNext: false });
        expect(map.look('Long Road')).toMatchObject({ opens: true, gold: false });
        map.ask();
        expect(map.look('Long Road')).toMatchObject({ opens: true, white: true });
        map.tap('Long Road');
        expect(map.look('Green Ranch')).toMatchObject({ opens: true, gold: false });
    });
});

describe('MAP-660: a pin that is not Next’s', () => {
    const side: WayMapOptions = { next: { locationId: 'marsh', pinId: 'reeds' } };

    it('has the same way back, and the way on to it stays open, with no "Next" on it', () => {
        const map = open(side);
        /* nobody asked for the ranch yet: the road is no one's way */
        expect(map.look('Long Road')).toBeUndefined();
        map.ask();
        expect(map.look('Long Road')).toMatchObject({ opens: true, white: true, gold: false });
        map.tap('Long Road');
        expect(map.look('Broad Field')).toMatchObject({ opens: true, white: true });
        expect(map.look('Green Ranch')).toMatchObject({ opens: true, gold: false });
        map.tap('Green Ranch');
        expect(map.place()).toContain('Green Ranch');
        map.tap('Long Road');
        map.tap('Broad Field');
        expect(map.look('Long Road')).toBeUndefined();
    });

    it('is still open after the page is loaded again on a place of the way', () => {
        const map = open(side);
        map.ask();
        map.tap('Long Road');
        map.unmount();
        const again = open(side);
        expect(again.place()).toContain('Long Road');
        expect(again.look('Green Ranch')).toMatchObject({ opens: true });
        expect(again.look('Broad Field')).toMatchObject({ opens: true, white: true });
    });
});

describe('MAP-310: "Show on map" for another place', () => {
    const step = (map: ReturnType<typeof open>) =>
        map.container.querySelector('[aria-label^="Zoom: step"]')?.getAttribute('aria-label');

    it('opens it whole, and the pin is still lit', () => {
        const map = open();
        map.ask();
        expect(map.place()).toContain('Green Ranch');
        expect(step(map)).toContain('step 1 of');
        expect(map.container.querySelector('.is-spotlight')?.textContent).toContain('Rider');
    });

    it('opens it whole though their own map was zoomed in', () => {
        const map = open();
        const zoom = map.container.querySelector<HTMLElement>('[aria-label^="Zoom: step"]');
        map.click(zoom ?? undefined);
        expect(step(map)).not.toContain('step 1 of');
        map.ask();
        expect(step(map)).toContain('step 1 of');
    });

    it("in the player's own place goes close to the pin, as before", () => {
        const spotlight = { target: { landmarkId: 'field_to_marsh' }, seq: 7 };
        const map = open({ map: { spotlight } });
        expect(step(map)).toContain('step 2 of');
    });
});
