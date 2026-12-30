import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    GameManifestSchema,
    guardNotNull,
    type LocationMapConfig,
    type MapLandmark,
    type MapLayer,
    type Position3D,
} from '@mabelguide/sdk';
import { MapPanel } from './MapPanel.js';
import { replyNamesKept } from '../ai/reply-filters.js';
import { useLiveActors } from '../hooks/useLiveActors.js';
import { useMapLayer } from '../hooks/useMapLayer.js';
import { withSharedFloors } from '../session/sharedLayers.js';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { pos, state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';

/* MAP-509 (#794): a shared floor (a picture of the world) is no floor of a place's own: it never
 * counts as one for heights, takes no live actor, partner or player arrow, and is never the floor
 * the Map opens on or moves to by itself. */

const layer = (id: string, over: Partial<MapLayer> = {}): MapLayer => ({
    id,
    name: id,
    priority: 1,
    rooms: [],
    svg: `${id}.svg`,
    affine: [1, 0, 0, 0, 1, 0],
    headingOffsetDeg: 0,
    headingSign: 1,
    landmarks: ['a', 'b', 'c'].map((i, n) => ({ id: `${id}${i}`, label: i, world: [n, 0, n] })),
    ...over,
});

/* the place has one floor of its own (heights 0 to 10); the world floor is offered before it
 * by priority and takes in every height */
const manifestOf = (sharedLandmarks?: MapLandmark[]) =>
    GameManifestSchema.parse({
        schemaVersion: 1,
        gameId: 'g',
        requiresStateSchema: 1,
        title: 'G',
        capabilities: [],
        locations: {
            temple: {
                name: 'Temple',
                map: {
                    viewBox: [100, 100],
                    hysteresisMs: 500,
                    layers: [layer('f1', { yRange: [0, 10] })],
                },
            },
        },
        sharedLayers: [
            layer('whole', {
                priority: 0,
                yRange: [0, 100],
                name: 'Whole map',
                ...(sharedLandmarks ? { landmarks: sharedLandmarks } : {}),
            }),
        ],
        items: {},
    });

const placed = (sharedLandmarks?: MapLandmark[]): LocationMapConfig => {
    const m = manifestOf(sharedLandmarks);
    const map = m.locations.temple?.map;
    guardNotNull(map, 'the place has a map');
    return withSharedFloors(m, 'temple', map);
};

const actor = (id: string, y: number) => ({ id, label: id, x: 0, y, z: 0 });

describe('MAP-509: a shared floor is not a floor of the place', () => {
    function actorsOn(floor: 'f1' | 'whole') {
        const map = placed();
        const active = map.layers.find(l => l.id === floor);
        guardNotNull(active, 'the floor exists');
        const gameState = state({
            position: null,
            enemies: [actor('far_above', 500)],
            npcs: [actor('villager', 500)],
        });
        let seen: ReturnType<typeof useLiveActors> | undefined;
        const Probe = () => {
            seen = useLiveActors(
                gameState,
                { showEnemies: true, showNpcs: true },
                active,
                map.layers,
            );
            return null;
        };
        render(underSpoilers(<Probe />, scopeAt('all', { state: gameState })));
        guardNotNull(seen, 'rendered');
        return seen;
    }

    it("counts only the place's own floors for height: a one-floor place shows an actor at any height", () => {
        const r = actorsOn('f1');
        expect(r.enemies.map(a => a.id)).toEqual(['far_above']);
        expect(r.npcs.map(a => a.id)).toEqual(['villager']);
    });

    it('takes no live enemy or NPC on the shared floor', () => {
        const r = actorsOn('whole');
        expect(r.enemies).toEqual([]);
        expect(r.npcs).toEqual([]);
    });

    function layerFor(at: Position3D | null) {
        const mapConfig = placed();
        const gameState = state({ position: at });
        const out: { current?: ReturnType<typeof useMapLayer> } = {};
        const Probe = () => {
            out.current = useMapLayer({ mapConfig, positionRef: { current: at }, gameState });
            return null;
        };
        render(underSpoilers(<Probe />, scopeAt('all', { state: gameState })));
        guardNotNull(out.current, 'rendered');
        return out.current;
    }

    it('opens on a floor of the place, not the shared one that ranks first, with no position', () => {
        expect(layerFor(null).activeLayer.id).toBe('f1');
    });

    it("follows the player onto a floor of the place's own, though a shared floor holds their height", () => {
        const at = pos(1, 50, 1);
        expect(layerFor(at).activeLayer.id).toBe('f1');
        expect(layerFor(at).playerLayer.id).toBe('f1');
    });

    it('is a floor the player may pick: the same Map then shows it', () => {
        const out: { current?: ReturnType<typeof useMapLayer> } = {};
        const mapConfig = placed();
        const gameState = state({ position: null });
        const Probe = () => {
            out.current = useMapLayer({ mapConfig, positionRef: { current: null }, gameState });
            return null;
        };
        render(underSpoilers(<Probe />, scopeAt('all', { state: gameState })));
        expect(out.current?.activeLayer.id).toBe('f1');
        act(() => out.current?.setManualLayerId('whole'));
        expect(out.current?.activeLayer.id).toBe('whole');
        expect(out.current?.playerLayer.id).toBe('f1');
    });
});

describe('MAP-509: partners and the player arrow on a shared floor', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => vi.unstubAllGlobals());

    it('draws a partner on the place floor and none on the shared floor', () => {
        const gameState = state({
            position: pos(5, 5, 5),
            partners: [{ player: 2, locationId: 'temple', position: pos(6, 5, 6) }],
        });
        const r = render(<MapPanel {...props({ gameState, mapConfig: placed() })} />);
        const partners = () => r.container.querySelectorAll('.partner-pin').length;
        expect(partners()).toBe(1);
        /* the shared floor is listed after the place's own */
        const whole = [...r.container.querySelectorAll<HTMLElement>('button.fl-btn')].at(-1);
        guardNotNull(whole, 'the shared floor has a button');
        r.click(whole);
        expect(r.container.querySelector('button.fl-btn.active')).toBe(whole);
        expect(partners()).toBe(0);
    });

    it("Follow on a shared floor takes the Map back to the place's own floor, with Follow on", () => {
        const gameState = state({ position: pos(5, 5, 5) });
        const r = render(<MapPanel {...props({ gameState, mapConfig: placed() })} />);
        const buttons = () => [...r.container.querySelectorAll<HTMLElement>('button.fl-btn')];
        r.click(buttons().at(-1));
        expect(buttons().at(-1)?.classList.contains('active')).toBe(true);
        r.click(r.button('Follow'));
        expect(buttons()[0]?.classList.contains('active')).toBe(true);
        expect(buttons().at(-1)?.classList.contains('active')).toBe(false);
        expect(r.container.querySelector('.tool-btn.active')).not.toBeNull();
    });
});

describe('MAP-509: nothing goes to or from a pin on a shared floor', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => vi.unstubAllGlobals());

    const world = [
        { id: 'lake', label: 'Lake Hylia', world: [5, 0, 5] },
        { id: 'c1', label: 'c1', world: [1, 0, 1], kind: 'calibration' },
        { id: 'c2', label: 'c2', world: [2, 0, 2], kind: 'calibration' },
        { id: 'c3', label: 'c3', world: [3, 0, 3], kind: 'calibration' },
    ] as MapLandmark[];

    const cardOn = (floorIndex: number) => {
        const r = render(
            <MapPanel
                {...props({
                    gameState: state({ position: pos(5, 5, 5) }),
                    mapConfig: placed(world),
                    getSpotHint: lm =>
                        lm ? { title: lm.label, tier1: 'hint', landmark: lm } : null,
                })}
            />,
        );
        r.click([...r.container.querySelectorAll<HTMLElement>('button.fl-btn')].at(floorIndex));
        const pin = [...r.container.querySelectorAll<HTMLElement>('button.map-landmark')].find(b =>
            b.textContent?.includes('Lake'),
        );
        r.click(pin);
        return r.text();
    };

    it('has no "Mark route" on the card of a pin of the shared floor', () => {
        expect(cardOn(-1)).toContain('Lake Hylia');
        expect(cardOn(-1)).not.toContain('Mark route');
    });

    it('keeps the name of a pin of a shared floor out of a reply the level holds back', () => {
        const held = { ...world[0], revealWhen: { flag: 'seen' } } as MapLandmark;
        const gameState = state({ position: null, locationId: 'temple', flags: { seen: false } });
        const kept = replyNamesKept(
            {
                spoilers: scopeAt('left', { state: gameState }),
                manifest: {
                    ...manifestOf([held, ...world.slice(1)]),
                },
            },
            gameState,
        );
        expect(kept('try Lake Hylia next')).toBe(true);
    });

    it("is read by nothing else: the manifest's own places hold only their own floors", () => {
        const m = manifestOf(world);
        expect(m.locations.temple?.map?.layers.map(l => l.id)).toEqual(['f1']);
    });

    it("a note started on a shared floor is put at the middle of the view, not at the player's room", () => {
        const saved = vi.fn();
        const r = render(
            <MapPanel
                {...props({
                    gameState: state({ position: pos(20, 5, 30) }),
                    mapConfig: placed(),
                    onUpsertCustomPin: saved,
                    positionRef: { current: pos(20, 5, 30) },
                })}
            />,
        );
        r.click([...r.container.querySelectorAll<HTMLElement>('button.fl-btn')].at(-1));
        r.click(r.container.querySelector<HTMLElement>('[aria-label="Note"]') ?? undefined);
        const input = r.container.querySelector<HTMLInputElement>('input[maxlength="120"]');
        guardNotNull(input, 'the note form');
        act(() => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
                input,
                'Dig here',
            );
            input.dispatchEvent(new Event('input', { bubbles: true }));
        });
        act(() => {
            r.container
                .querySelector('form')
                ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        });
        expect(saved).toHaveBeenCalledTimes(1);
        const pin = saved.mock.calls[0]?.[0];
        /* the player's room (20, 30) is not the view's centre */
        expect([pin?.u, pin?.v]).toEqual([50, 50]);
    });
});
