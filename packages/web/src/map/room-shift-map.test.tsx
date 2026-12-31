import { selectMapLayer, type MapLayer, type PlacedActor, type Position3D } from '@mabelguide/sdk';
import { useLiveActors } from '../hooks/useLiveActors.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { describe, expect, it } from 'vitest';
import { PartnerPins } from '../MapPartners.js';
import {
    drawWalkedTrail,
    updateMarker,
    type AnimationEnv,
    type LoopState,
} from '../hooks/useMapAnimation.js';
import { oneLayerMap, pos, state as gameStateFor } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { playerNotePoint } from '../notes/note-draft.js';
import { LiveActorPin } from './MapPins.js';
import {
    findProjectWorldToMap3D,
    inRoomUnits,
    projectWorldToMap3D,
    type MapView3D,
} from './map-projection.js';

/* MAP-623, MAP-624 (#1169): a floor with `roomShift` places what the game gives in a room's own
 * units by that room's shift, and draws nothing for a room it lacks. */

const base = oneLayerMap([]).layers[0];
if (!base) throw new Error('no layer');
const plain: MapLayer = { ...base, rooms: [3, 7], affine: [2, 0, 0, 0, 2, 0], viewBox: [400, 300] };
const table: MapLayer = { ...plain, roomShift: { '3': [100, 0], '7': [0, 50] } };
const viewOf = (layer: MapLayer, yawDeg = 0, pitchDeg = 90): MapView3D => ({
    layer,
    vbW: 400,
    vbH: 300,
    angles: { yawDeg, pitchDeg },
    pivotY: 0,
});
const spot = { x: 20, y: 0, z: 30, headingDeg: 0 };

describe('MAP-623: the projection moves a room by its shift', () => {
    it.each([
        ['looking straight down', 0, 90],
        ['tilted and turned', 30, 50],
    ])(
        '%s: the same spot in two rooms lies apart by the difference of the shifts',
        (_n, yaw, pitch) => {
            const view = viewOf(table, yaw, pitch);
            const a = projectWorldToMap3D(view, { ...spot, roomId: 3 });
            const b = projectWorldToMap3D(view, { ...spot, roomId: 7 });
            const none = projectWorldToMap3D(view, spot);
            /* the shift is on the page before the tilt and turn: compare with the unshifted point
             * moved the same way */
            const shiftedA = projectWorldToMap3D(viewOf(plain, yaw, pitch), {
                ...spot,
                x: spot.x + 100,
            });
            expect(a.u).toBeCloseTo(shiftedA.u, 6);
            expect(a.v).toBeCloseTo(shiftedA.v, 6);
            expect(a.u).not.toBeCloseTo(b.u, 3);
            expect(none.u).toBeCloseTo(projectWorldToMap3D(viewOf(plain, yaw, pitch), spot).u, 6);
        },
    );
});

describe('MAP-624: no room, no mark', () => {
    it('a room the table lacks, or none named, is not placed', () => {
        const view = viewOf(table);
        expect(findProjectWorldToMap3D(view, { ...spot, roomId: 9 })).toBeUndefined();
        expect(findProjectWorldToMap3D(view, inRoomUnits(spot))).toBeUndefined();
        expect(findProjectWorldToMap3D(view, { ...spot, roomId: 3 })).toBeDefined();
    });

    it('a pin (no room named) is placed by the world, never shifted', () => {
        expect(projectWorldToMap3D(viewOf(table), spot)).toEqual(
            projectWorldToMap3D(viewOf(plain), spot),
        );
    });

    it.each([0, 30])(
        'an old map is drawn exactly as before, whatever room is named (yaw %i)',
        yaw => {
            const view = viewOf(plain, yaw, 60);
            const before = projectWorldToMap3D(view, spot);
            expect(projectWorldToMap3D(view, { ...spot, roomId: 3 })).toEqual(before);
            expect(projectWorldToMap3D(view, inRoomUnits(spot))).toEqual(before);
            expect(projectWorldToMap3D(view, { ...spot, roomId: 99 })).toEqual(before);
        },
    );
});

describe('MAP-624: the Map uses it', () => {
    const SVG = 'http://www.w3.org/2000/svg';
    const env = (layer: MapLayer, at: Position3D, trail: Position3D[] = [at]) => {
        const pinEl = document.createElement('div');
        const line = document.createElementNS(SVG, 'polyline');
        const fake = {
            layer,
            layers: [layer],
            vbW: 400,
            vbH: 300,
            showWalkedTrail: true,
            trail: null,
            positionRef: { current: at },
            trailRef: { current: trail },
            angles3dRef: { current: { yawDeg: 0, pitchDeg: 90 } },
            pivotYRef: { current: 0 },
            camRef: { current: { zoom: 1, panX: 0, panY: 0 } },
            geomRef: { current: { stW: 400, stH: 300, vpW: 400, vpH: 300 } },
            stageElRef: { current: null },
            pinElRef: { current: pinEl },
            walkedLineRef: { current: line },
            applyCameraDom: () => undefined,
            clampPan: (_z: number, panX: number, panY: number) => ({ panX, panY }),
        };
        /* a test's own fake of the loop's environment: these two functions read only these members */
        return { env: fake as unknown as AnimationEnv, pinEl, line };
    };
    const state = (): LoopState => ({
        smoothU: null,
        smoothV: null,
        lastTrailKey: '',
        planned: null,
        floorKey: null,
    });
    const left = (layer: MapLayer, at: Position3D) => {
        const a = env(layer, at);
        updateMarker(a.env, state(), at);
        return a.pinEl;
    };

    it('the arrow of two rooms with the same spot stands apart, in the table order', () => {
        const a = left(table, { ...spot, roomId: 3 });
        const b = left(table, { ...spot, roomId: 7 });
        expect(a.style.opacity).toBe('1');
        expect(a.style.left).toBe('60%');
        expect(a.style.top).toBe('20%');
        expect(b.style.left).toBe('10%');
        expect(b.style.top).toBe('53.33%');
    });

    it('the arrow of a room the table lacks, or of none, is not drawn', () => {
        for (const at of [{ ...spot, roomId: 9 }, spot]) {
            const pinEl = left(table, at);
            expect(pinEl.style.opacity).toBe('0');
            expect(pinEl.style.left).toBe('');
        }
    });

    it('an old map draws the arrow where it did, whatever room is named', () => {
        const none = left(plain, spot);
        const named = left(plain, { ...spot, roomId: 3 });
        expect(none.outerHTML).toBe(named.outerHTML);
        expect(none.style.left).toBe('10%');
    });

    it('the walked trail keeps only the rooms the table has, each shifted', () => {
        const a = env(table, spot, [
            { ...spot, roomId: 3 },
            { ...spot, roomId: 9 },
            spot,
            { ...spot, roomId: 7 },
        ]);
        drawWalkedTrail(a.env, state());
        expect(a.line.getAttribute('points')).toBe('240.0,60.0 40.0,160.0');
    });

    it('a live enemy is not drawn in a room the table lacks, and a partner never on such a floor', () => {
        const actor = (roomId: number | undefined): PlacedActor => ({
            id: 'e',
            label: 'Zombie',
            x: spot.x,
            y: spot.y,
            z: spot.z,
            ...(roomId === undefined ? {} : { roomId }),
        });
        const pin = (layer: MapLayer, roomId: number | undefined) =>
            render(
                <LiveActorPin
                    actor={actor(roomId)}
                    kind="enemy"
                    view={viewOf(layer)}
                    tokenUrl={null}
                    onOpen={() => undefined}
                />,
            ).container.querySelectorAll('button').length;
        expect(pin(table, 3)).toBeGreaterThan(0);
        expect(pin(table, 9)).toBe(0);
        expect(pin(table, undefined)).toBe(0);
        expect(pin(plain, undefined)).toBeGreaterThan(0);
        expect(pin(plain, 9)).toBeGreaterThan(0);
        const partners = [{ player: 2, x: spot.x, y: spot.y, z: spot.z, headingDeg: 0 }];
        const count = (layer: MapLayer) =>
            render(
                <PartnerPins partners={partners} view={viewOf(layer)} />,
            ).container.querySelectorAll('.partner-pin').length;
        expect(count(table)).toBe(0);
        expect(count(plain)).toBe(1);
    });

    /* the floor and the player's room are chosen by the room number, shifted or not */
    const other: MapLayer = { ...plain, id: 'other', priority: 1, rooms: [5] };
    const floors = (first: MapLayer) => ({
        viewBox: [400, 300] as [number, number],
        hysteresisMs: 500,
        layers: [first, other],
    });

    it('a room the table lacks still picks its floor, and draws no arrow on it', () => {
        const at = { ...spot, roomId: 7 };
        const map = floors({ ...table, roomShift: { '3': [100, 0] } });
        expect(selectMapLayer(map, at, null, 0).layerId).toBe(table.id);
        expect(selectMapLayer(floors(plain), at, null, 0).layerId).toBe(table.id);
        expect(selectMapLayer(map, { ...at, roomId: 5 }, null, 0).layerId).toBe('other');
        const drawn = (layer: MapLayer) => {
            const a = env(layer, at);
            updateMarker(a.env, state(), at);
            return a.pinEl.style.opacity;
        };
        expect(drawn({ ...table, roomShift: { '3': [100, 0] } })).toBe('0');
        expect(drawn(plain)).toBe('1');
    });

    it("the player's room is covered by live actors with or without a shift on it", () => {
        const room = (roomId: number): PlacedActor => ({
            id: `n${roomId}`,
            label: `n${roomId}`,
            x: 0,
            y: 0,
            z: 0,
            roomId,
        });
        const covered = (layer: MapLayer, playerRoom: number) => {
            const gameState = gameStateFor({ position: pos(1, 0, 1, playerRoom), npcs: [room(3)] });
            let seen: ReturnType<typeof useLiveActors> | undefined;
            const Probe = () => {
                seen = useLiveActors(gameState, { showEnemies: true, showNpcs: true }, layer, [
                    layer,
                ]);
                return null;
            };
            render(underSpoilers(<Probe />, scopeAt('all', { state: gameState })));
            return [...(seen?.npcCoveredRooms ?? [])].sort();
        };
        /* room 7 has no shift, room 3 has: the player's room is counted as theirs either way */
        expect(covered(table, 7)).toEqual([3, 7]);
        expect(covered(table, 3)).toEqual([3]);
        expect(covered(plain, 7)).toEqual([3, 7]);
    });
});

describe('MAP-624: what keeps a world point is given the player as one', () => {
    it('a note on the player keeps their shifted spot, where the pins are, and is as before without', () => {
        const at = { ...spot, roomId: 3 };
        expect(playerNotePoint(viewOf(table), at)).toEqual({ u: 240, v: 60, world: [120, 0, 30] });
        expect(playerNotePoint(viewOf(table), { ...at, roomId: 7 })).toEqual({
            u: 40,
            v: 160,
            world: [20, 0, 80],
        });
        expect(playerNotePoint(viewOf(plain), at)).toEqual({ u: 40, v: 60, world: [20, 0, 30] });
    });

    it('no note is put on the player in a room the table lacks, or none', () => {
        expect(playerNotePoint(viewOf(table), { ...spot, roomId: 9 })).toBeNull();
        expect(playerNotePoint(viewOf(table), spot)).toBeNull();
    });
});
