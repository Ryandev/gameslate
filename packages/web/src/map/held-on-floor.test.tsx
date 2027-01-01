import { describe, expect, it } from 'vitest';
import type { MapLayer } from '@mabelguide/sdk';
import { PartnerPins } from '../MapPartners.js';
import { render } from '../testing/render.js';
import { LiveActorPin } from './MapPins.js';
import { oneLayerMap } from '../testing/fixtures.js';
import { heldOnFloor, markPlace } from './held-on-floor.js';
import { projectWorldToMap3D, type MapView3D } from './map-projection.js';

const [vbW, vbH] = [200, 150];
const [base] = oneLayerMap([]).layers;
if (!base) throw new Error('no layer');
const layer: MapLayer = { ...base, affine: [1, 0, 0, 0, 1, 0] };
const turned = (yawDeg: number, pitchDeg = 90): MapView3D => ({
    layer,
    vbW,
    vbH,
    angles: { yawDeg, pitchDeg },
    pivotY: 0,
});
const apart = (at: { u: number; v: number }, to: { u: number; v: number }) =>
    Math.hypot(at.u - to.u, at.v - to.v);
const NOTHING = 1e-6;

describe('MAP-648: a mark is held to the floor as it is turned', () => {
    it('on a map that isn’t turned, at the edge of its box', () => {
        expect(heldOnFloor(turned(0), { u: -30, v: 75 })).toEqual({ u: 0, v: 75 });
        expect(heldOnFloor(turned(0), { u: 50, v: 400 })).toEqual({ u: 50, v: 150 });
        expect(markPlace(turned(0), { u: 0, v: 75 })).toEqual({ left: '1.00%', top: '50.00%' });
    });

    it.each([45, 90, 200])('turned %i degrees, one on the floor is where it is', yaw => {
        for (const pitch of [90, 46])
            for (const [x, z] of [
                [6, 140],
                [194, 10],
            ] as const)
                for (const y of [0, 40]) {
                    const p = projectWorldToMap3D(turned(yaw, pitch), { x, y, z });
                    expect(apart(heldOnFloor(turned(yaw, pitch), p), p)).toBeLessThan(NOTHING);
                }
    });

    it('turned, one past the floor is at its nearest edge, at its own height', () => {
        for (const y of [0, 40]) {
            const view = turned(45, 46);
            const past = projectWorldToMap3D(view, { x: -30, y, z: 75 });
            const edge = projectWorldToMap3D(view, { x: 0, y, z: 75 });
            expect(apart(heldOnFloor(view, past), edge)).toBeLessThan(NOTHING);
        }
    });

    it('tilted, one whose height isn’t known is left where it is', () => {
        const at = { u: 100, v: 2 };
        expect(heldOnFloor(turned(0, 46), at)).toBe(at);
    });

    it('a partner and a live enemy in a turned floor’s corner are drawn on their spot', () => {
        const view = turned(45);
        const { u, v } = projectWorldToMap3D(view, { x: 6, y: 0, z: 140 });
        const [left, top] = [
            `${((u / vbW) * 100).toFixed(2)}%`,
            `${((v / vbH) * 100).toFixed(2)}%`,
        ];
        const at = { x: 6, y: 0, z: 140 };
        const t = render(
            <>
                <PartnerPins partners={[{ player: 2, ...at }]} view={view} />
                <LiveActorPin
                    actor={{ id: 'e1', label: 'Slime', ...at }}
                    kind="enemy"
                    view={view}
                    tokenUrl={null}
                    onOpen={() => undefined}
                />
            </>,
        );
        for (const mark of ['.partner-pin', '.map-landmark']) {
            const style = t.container.querySelector<HTMLElement>(mark)?.style;
            expect([style?.left, style?.top], mark).toEqual([left, top]);
        }
    });
});
