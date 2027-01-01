import { useEffect, useState, type MutableRefObject } from 'react';
import { flushSync } from 'react-dom';
import type { Camera3DAngles } from '../map/map-projection.js';
import type { MapCamera } from './useMapCamera.js';
import type { PagePoint } from './mapRoom.js';
import { useLatest } from './useLatest.js';

export const TOP_DOWN: Camera3DAngles = { yawDeg: 0, pitchDeg: 90 };

/** The fingers' turn that the next frame draws. */
interface Waiting {
    angles: Camera3DAngles | null;
    frame: number;
}

export interface MapAngles {
    /** as the page is drawn */
    angles3d: Camera3DAngles;
    /** as they are now: a turn the next frame draws included */
    angles3dRef: MutableRefObject<Camera3DAngles>;
    /** the angles alone: a place opened, or a view set anew with its own pan */
    setAngles3d: (next: Camera3DAngles) => void;
    waiting: Waiting;
}

/** How the map is turned and tilted. */
export function useMapAngles(): MapAngles {
    const [angles3d, setDrawn] = useState(TOP_DOWN);
    const [waiting] = useState<Waiting>(() => ({ angles: null, frame: 0 }));
    const angles3dRef = useLatest(waiting.angles ?? angles3d);
    useEffect(() => () => cancelAnimationFrame(waiting.frame), [waiting]);
    const [setAngles3d] = useState(() => (next: Camera3DAngles) => {
        waiting.angles = null;
        angles3dRef.current = next;
        setDrawn(next);
    });
    return { angles3d, angles3dRef, setAngles3d, waiting };
}

/**
 * MAP-648: every turn of a map that keeps the place looked at. The angles and the pan that goes with them
 * are always drawn together: a frame of the one without the other is the map jumping.
 */
function turnsOf(camera: MapCamera, { angles3dRef, setAngles3d, waiting }: MapAngles) {
    const draw = (next: Camera3DAngles) => {
        flushSync(() => {
            setAngles3d(next);
            camera.syncHudState();
        });
        camera.applyCameraDom();
    };
    return {
        /** a button: about the middle of the page */
        turnTo: (next: Camera3DAngles) => {
            camera.turnTo(next);
            draw(next);
        },
        /** the fingers or the mouse, which may move several times a frame: drawn once in it */
        turnByHand: (next: Camera3DAngles, at?: PagePoint) => {
            camera.turnTo(next, at);
            angles3dRef.current = next;
            const isWaiting = waiting.angles !== null;
            waiting.angles = next;
            if (isWaiting) return;
            waiting.frame = requestAnimationFrame(() => {
                if (waiting.angles) draw(waiting.angles);
            });
        },
        /** the floor shown can't be seen as it is turned: for a layout effect, whose change is drawn
         * before the page is */
        layTo: (next: Camera3DAngles) => {
            camera.turnTo(next);
            setAngles3d(next);
            camera.applyCameraDom();
        },
    };
}

/** The turns of this panel's map: the same functions for as long as it is there. */
export function useMapTurn(camera: MapCamera, angles: MapAngles): ReturnType<typeof turnsOf> {
    camera.angles = angles.angles3dRef.current;
    const [turns] = useState(() => turnsOf(camera, angles));
    return turns;
}
