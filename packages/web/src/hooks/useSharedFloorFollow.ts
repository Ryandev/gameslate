import { useEffect, useRef, type MutableRefObject } from 'react';
import type { MapLayer } from '@mabelguide/sdk';
import { isSharedFloor } from '../session/sharedLayers.js';
import { showOwnFloor } from '../map/followOwn.js';

/**
 * Follow on a shared floor (MAP-509): picking one with Follow on shows it whole, with Follow off
 * (there is nothing of the player on it to follow), and the way back to an own floor puts Follow
 * back if it was on.
 */
export function useSharedFloorFollow(
    onShared: boolean,
    camera: {
        camRef: { current: { follow: boolean } };
        toggleFollow: () => void;
        resumeFollow: () => void;
        zoomOutUnlessFollowing: () => void;
    },
) {
    const was = useRef(onShared);
    const rememberedFollow = useRef(false);
    useEffect(() => {
        if (onShared === was.current) return;
        was.current = onShared;
        const cam = camera.camRef.current;
        if (onShared) {
            rememberedFollow.current = cam.follow;
            /* not the player's press: Follow is only put aside */
            cam.follow = false;
            camera.zoomOutUnlessFollowing();
        } else if (rememberedFollow.current) {
            rememberedFollow.current = false;
            if (!cam.follow) camera.resumeFollow();
        }
    }, [onShared, camera]);
}

/** The Map's way back to the player's own floor: clears the floor picked, and sets what "Open map"
 * on the player's own place does (`showOwn`); with Follow's way over a shared floor. */
export function useOwnFloor(o: {
    layer: { activeLayer: MapLayer; setManualLayerId: (id: string | null) => void };
    camera: Parameters<typeof useSharedFloorFollow>[1];
    follow: boolean;
    showOwn: MutableRefObject<() => void>;
}): () => void {
    const clear = () => o.layer.setManualLayerId(null);
    o.showOwn.current = () => showOwnFloor(o.camera, o.follow, clear);
    useSharedFloorFollow(isSharedFloor(o.layer.activeLayer), o.camera);
    return clear;
}
