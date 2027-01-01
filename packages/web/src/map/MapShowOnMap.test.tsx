import type { GameManifest, LocationMapConfig } from '@mabelguide/sdk';
import { act, useRef, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    showAreaPin,
    useLeaveViewedArea,
    useViewedArea,
    type ViewedArea,
} from '../hooks/useViewedArea.js';
import { useLiveSession } from '../hooks/useLiveSession.js';
import { mapPanelProps } from '../testing/mapPanelProps.js';
import { oneLayerMap, pin, state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { stubFloorWidths } from '../testing/floorWidths.js';
import { MapPanel } from './MapPanel.js';

/* "Show on map" through the real Map panel, the real live session and a daemon that echoes every
 * spotlight and trail back to its screens, as the real one does (ws-session.ts). */

class EchoSocket {
    static OPEN = 1;
    readyState = 1;
    onopen: (() => void) | null = null;
    onclose: (() => void) | null = null;
    onmessage: ((ev: { data: string }) => void) | null = null;
    send = (raw: string) => {
        const msg = JSON.parse(raw) as { type: string; clear?: boolean; landmarkId?: string };
        const echo =
            msg.type === 'spotlight'
                ? {
                      type: 'ui:spotlight',
                      target: msg.clear || !msg.landmarkId ? null : { landmarkId: msg.landmarkId },
                  }
                : msg.type === 'trail'
                  ? { type: 'ui:trail', trail: null }
                  : null;
        if (echo)
            setTimeout(
                () => this.onmessage?.({ data: JSON.stringify({ ...echo, timestamp: 1 }) }),
                5,
            );
    };
    close = vi.fn();
}

const lab = pin('lab_chest', { label: 'Lesser Demon', world: [55, 0, 40] });
const wholePin = pin('lab_whole_pin', { world: [30, 0, 30] });
/* the Whole map has the lowest priority number, which a map with no player position opens on */
function labMap(): LocationMapConfig {
    const whole = oneLayerMap([wholePin], 'whole');
    const local = oneLayerMap([lab], 'local');
    const [w] = whole.layers;
    const [l] = local.layers;
    if (!w || !l) throw new Error('no layers');
    return { ...whole, layers: [w, { ...l, priority: 5 }] };
}
/* the player's own place: a Whole map and a Local map, as a game with that switch has */
function homeMap(): LocationMapConfig {
    const whole = oneLayerMap([], 'home_whole');
    const local = oneLayerMap([], 'home_local');
    const [w] = whole.layers;
    const [l] = local.layers;
    if (!w || !l) throw new Error('no layers');
    return { ...whole, layers: [w, { ...l, priority: 5 }] };
}
const manifest: GameManifest = {
    schemaVersion: 1,
    gameId: 'g',
    requiresStateSchema: 2,
    title: 'G',
    capabilities: ['location'],
    locations: {
        save_room: { name: 'Save Room', map: homeMap() },
        crypt: {
            name: 'Crypt of the Forgotten Kings and Their Long Names',
            map: oneLayerMap([pin('crypt_pin')], 'crypt1'),
        },
        lab: { name: 'Alchemy Laboratory', map: labMap() },
    },
    items: {},
};
const api: {
    show: () => void;
    tab: (panel: 'map' | 'missions') => void;
    /** the player walks into another place */
    move: (locationId: string) => void;
    /** the spotlight is not given to the Map, so only the floor asked for can choose the floor */
    unlit: boolean;
    /** the player's own place has a single floor: no Local/Whole switch */
    single: boolean;
    where: { id: string; pin: typeof lab; layer: string };
} = {
    unlit: false,
    single: false,
    where: { id: 'lab', pin: lab, layer: 'local' },
    show: () => undefined,
    tab: () => undefined,
    move: () => undefined,
};

function Harness() {
    const live = useLiveSession();
    const [panel, setPanel] = useState<'map' | 'missions'>('map');
    api.tab = setPanel;
    const [playerAt, setPlayerAt] = useState('save_room');
    api.move = setPlayerAt;
    const here = state({ locationId: playerAt });
    const hereName = manifest.locations[playerAt]?.name ?? '';
    const ownMap =
        playerAt !== 'save_room'
            ? (manifest.locations[playerAt]?.map ?? homeMap())
            : api.single
              ? oneLayerMap([], 'only')
              : homeMap();
    const setActivePanel = (id: string) => setPanel(id === 'map' ? 'map' : 'missions');
    const [viewed, setViewed] = useState<ViewedArea | null>(null);
    const memo = useRef({
        now: { current: false },
        press: { current: null },
        level: { current: null },
        game: { current: null },
        resume: { current: false },
        layer: { current: null as string | null },
    }).current;
    const viewedProps = useViewedArea({
        gameId: 'g',
        gameState: here,
        manifest,
        hereName,
        viewedArea: viewed,
        setViewedArea: setViewed,
        showSpotlight: live.showSpotlight,
        resumeFollow: memo.resume,
        resumeLayer: memo.layer,
        homeMap: ownMap,
    });
    useLeaveViewedArea(panel === 'map', {
        viewedArea: viewed,
        setViewedArea: setViewed,
        showSpotlight: live.showSpotlight,
        resumeFollow: memo.resume,
    });
    api.show = () => {
        const where = api.where;
        showAreaPin(
            {
                gameId: 'g',
                setViewedArea: setViewed,
                showSpotlight: live.showSpotlight,
                setActivePanel,
                followNow: memo.now,
            },
            where.id,
            where.pin,
            where.layer,
        );
    };
    if (panel !== 'map') return <p>Missions</p>;
    return (
        <MapPanel
            {...mapPanelProps({
                locationId: playerAt,
                place: { title: hereName },
                mapConfig: ownMap,
                gameState: here,
                spotlight: api.unlit ? undefined : live.spotlight,
                followMemo: memo,
                ...viewedProps,
            })}
        />
    );
}

const tabs = (r: ReturnType<typeof render>) => [...r.container.querySelectorAll('[role=tab]')];
/* the player's own floor tabs carry no id in the DOM: found by their label */
const tab = (r: ReturnType<typeof render>, id: string) =>
    tabs(r).find(b => b.textContent === id) as HTMLElement | undefined;
const selected = (r: ReturnType<typeof render>) =>
    tabs(r)
        .filter(b => b.getAttribute('aria-selected') === 'true')
        .map(b => b.textContent);

const settle = () => act(() => new Promise<void>(done => setTimeout(done, 40)));

describe('Show on map through the real Map panel', () => {
    beforeEach(() => {
        api.unlit = false;
        api.single = false;
        api.where = { id: 'lab', pin: lab, layer: 'local' };
        vi.stubGlobal('WebSocket', EchoSocket);
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it("ITEMS-76: opens on the floor that holds the pin, not the map's first", async () => {
        const r = render(<Harness />);
        act(() => api.show());
        await settle();
        expect(r.container.querySelector('.map-landmark')?.textContent).toContain('Lesser Demon');
    });

    it("ITEMS-76: the pin stays lit once the daemon's echoes have come back", async () => {
        const r = render(<Harness />);
        act(() => api.show());
        await settle();
        expect(r.container.querySelector('.map-landmark.is-spotlight')).not.toBeNull();
    });

    const following = (r: ReturnType<typeof render>) =>
        [...r.container.querySelectorAll('.tool-btn.active')].some(b =>
            b.textContent?.includes('Follow'),
        );

    it("MAP-311: picking a floor of the player's place leaves Follow on when it was on before Show on map", async () => {
        const r = render(<Harness />);
        r.click(r.button('Follow'));
        expect(following(r)).toBe(true);
        act(() => api.show());
        await settle();
        r.click(tab(r, 'home_local'));
        await settle();
        expect(following(r)).toBe(true);
    });

    it("MAP-311: picking a floor of the player's place leaves Follow off when it was off before", async () => {
        const r = render(<Harness />);
        act(() => api.show());
        await settle();
        r.click(tab(r, 'home_local'));
        await settle();
        expect(following(r)).toBe(false);
    });

    /* the button is on Missions: the Map is not mounted when it is pressed */
    it('ITEMS-76, MAP-311: from another tab, the floor with the pin, the lit pin, and Follow as it was after a floor pick', async () => {
        const r = render(<Harness />);
        r.click(r.button('Follow'));
        act(() => api.tab('missions'));
        act(() => api.show());
        await settle();
        expect(r.container.querySelector('.map-landmark')?.textContent).toContain('Lesser Demon');
        expect(r.container.querySelector('.map-landmark.is-spotlight')).not.toBeNull();
        r.click(tab(r, 'home_local'));
        await settle();
        expect(following(r)).toBe(true);
    });

    it('ITEMS-76: with no player position the Whole map is the first floor; the Map opens on the Local one that holds the pin, with no spotlight to move it', async () => {
        api.unlit = true;
        const r = render(<Harness />);
        act(() => api.tab('missions'));
        act(() => api.show());
        await settle();
        expect(r.container.querySelector('.map-landmark')?.textContent).toContain('Lesser Demon');
        expect(r.container.querySelector('.map-landmark')?.textContent).toContain('Lesser Demon');
    });

    it("ITEMS-76, MAP-310: the area is a third tab, selected, named for the area, beside the floors of the player's own place", async () => {
        const r = render(<Harness />);
        act(() => api.show());
        await settle();
        expect(tabs(r).map(b => b.textContent)).toEqual([
            'home_whole',
            'home_local',
            'Alchemy Laboratory',
        ]);
        expect(selected(r)).toEqual(['Alchemy Laboratory']);
    });

    it('MAP-310: the name plate is not drawn and no Back button: the tab says the name once', async () => {
        const r = render(<Harness />);
        act(() => api.show());
        await settle();
        expect(r.container.querySelector('.map-place-caption:not(.is-ghost)')).toBeNull();
        expect(r.container.querySelector('.map-viewing')).toBeNull();
    });

    it("MAP-310: a game with no Local/Whole switch gets the tab beside a tab for the player's own place", async () => {
        api.single = true;
        const r = render(<Harness />);
        act(() => api.show());
        await settle();
        expect(tabs(r).map(b => b.textContent)).toEqual(['Save Room', 'Alchemy Laboratory']);
        expect(selected(r)).toEqual(['Alchemy Laboratory']);
        r.click(tabs(r)[0] as HTMLElement);
        await settle();
        expect(tabs(r)).toHaveLength(0);
        expect(r.container.querySelector('.map-place-caption')?.textContent).toBe('Save Room');
    });

    it("MAP-310, MAP-311: a floor of the player's own place ends it: that floor, no third tab, Follow as it was", async () => {
        const r = render(<Harness />);
        r.click(r.button('Follow'));
        act(() => api.show());
        await settle();
        r.click(tab(r, 'home_local'));
        await settle();
        expect(selected(r)).toEqual(['home_local']);
        expect(tabs(r)).toHaveLength(2);
        expect(r.container.querySelector('.map-landmark.is-spotlight')).toBeNull();
        expect(following(r)).toBe(true);
    });

    it("MAP-310: switching to another panel ends it: the Map comes back on the player's own place", async () => {
        const r = render(<Harness />);
        act(() => api.show());
        await settle();
        act(() => api.tab('missions'));
        act(() => api.tab('map'));
        await settle();
        expect(tabs(r).map(b => b.textContent)).toEqual(['home_whole', 'home_local']);
    });

    it('MAP-310: showing another place replaces the tab, never two', async () => {
        const r = render(<Harness />);
        act(() => api.show());
        await settle();
        api.where = { id: 'crypt', pin: pin('crypt_pin'), layer: 'crypt1' };
        act(() => api.tab('map'));
        act(() => api.show());
        await settle();
        const names = tabs(r).map(b => b.textContent);
        expect(names).toEqual([
            'home_whole',
            'home_local',
            'Crypt of the Forgotten Kings and Their Long Names',
        ]);
    });

    const pick = (r: ReturnType<typeof render>, value: string) => {
        const select = r.container.querySelector<HTMLSelectElement>('select');
        if (!select) throw new Error('no select');
        act(() => {
            select.value = value;
            select.dispatchEvent(new Event('change', { bubbles: true }));
        });
    };

    it('MAP-310: where the floors and the place do not fit one row, the set is one dropdown on the place, its name unabridged', async () => {
        stubFloorWidths({ rowPx: 500, roomPx: 300 });
        api.where = {
            id: 'crypt',
            pin: pin('crypt_pin'),
            layer: 'crypt1',
        };
        const r = render(<Harness />);
        act(() => api.show());
        await settle();
        expect(tabs(r)).toHaveLength(0);
        expect(r.container.querySelectorAll('select')).toHaveLength(1);
        const select = r.container.querySelector('select');
        expect(select?.selectedOptions[0]?.textContent).toBe(
            'Crypt of the Forgotten Kings and Their Long Names',
        );
        expect([...(select?.options ?? [])].map(o => o.textContent)).toEqual([
            'home_whole',
            'home_local',
            'Crypt of the Forgotten Kings and Their Long Names',
        ]);
    });

    it("MAP-310, MAP-311: picking one of the player's floors in that dropdown ends the visit, on that floor", async () => {
        stubFloorWidths({ rowPx: 500, roomPx: 300 });
        const r = render(<Harness />);
        act(() => api.show());
        await settle();
        pick(r, 'tab:home_local');
        await settle();
        expect(r.container.querySelector('.map-place-caption')?.textContent).toBe('Save Room');
        expect(r.container.querySelector<HTMLSelectElement>('select')?.value).toBe('home_local');
        expect(r.container.querySelector('.map-landmark.is-spotlight')).toBeNull();
    });

    it('MAP-311: tapping Follow on the area ends the visit and turns Follow on, whatever it was', async () => {
        const r = render(<Harness />);
        act(() => api.show());
        await settle();
        r.click(r.button('Follow'));
        await settle();
        expect(tabs(r).map(b => b.textContent)).toEqual(['home_whole', 'home_local']);
        expect(following(r)).toBe(true);
    });

    it('MAP-311: tapping Follow when it was on before and is on again after', async () => {
        const r = render(<Harness />);
        r.click(r.button('Follow'));
        act(() => api.show());
        await settle();
        r.click(r.button('Follow'));
        await settle();
        expect(following(r)).toBe(true);
    });

    it('MAP-311: when the player walks into the shown place the visit ends, Follow as it was, and it does not come back on leaving', async () => {
        const r = render(<Harness />);
        r.click(r.button('Follow'));
        act(() => api.show());
        await settle();
        act(() => api.move('lab'));
        await settle();
        expect(r.container.querySelector('.seg-viewed')).toBeNull();
        expect(following(r)).toBe(true);
        act(() => api.move('crypt'));
        await settle();
        expect(r.container.querySelector('.seg-viewed')).toBeNull();
        expect(r.container.querySelector('.map-landmark.is-spotlight')).toBeNull();
        expect(r.container.querySelector('.map-place-caption')?.textContent).toContain('Crypt');
    });

    it('ITEMS-76: showing a pin on another floor of the place already shown opens that floor, the pin lit', async () => {
        const r = render(<Harness />);
        act(() => api.show());
        await settle();
        api.where = { id: 'lab', pin: wholePin, layer: 'whole' };
        act(() => api.show());
        await settle();
        expect(r.container.querySelector('.map-landmark.is-spotlight')?.textContent).toContain(
            'lab whole pin',
        );
    });
});
