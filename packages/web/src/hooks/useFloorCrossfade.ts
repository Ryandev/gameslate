import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MapLayer } from '@gameslate/sdk';
import {
    floorTransition,
    outgoingTransform,
    type FloorTransition,
} from '../map/floorTransition.js';
import { useLatest } from './useLatest.js';

/** How long the old floor takes to fade out as the new one fades in: quick, never in the way. */
export const FADE_MS = 200;

interface Held<S> {
    layer: MapLayer;
    snapshot: S;
}

/** The floor just left: what was drawn of it, and where to lay it on the new floor's frame. */
export interface Outgoing<S> extends Held<S> {
    transform: string | null;
}

export interface CrossfadeOptions<S> {
    layer: MapLayer;
    /** what is drawn of this floor now, kept as it is when the floor is left */
    snapshot: S;
    viewBox: readonly [number, number];
    /** false (tilted or turned): a change of floor is as it was before this existed */
    enabled: boolean;
    reducedMotion: boolean;
    /** the floors overlap and are tied together: keep the place (MAP-333, MAP-334) */
    onSwitch: (from: MapLayer, to: MapLayer, transition: FloorTransition) => void;
    /** the new floor is all that shows: check the view is on it (MAP-337) */
    onSettled: (to: MapLayer) => void;
}

/**
 * The state of the crossfade between floors: on a change to a floor that overlaps the old one
 * (MAP-333, MAP-334) the old floor's last drawing is held for `FADE_MS`, then let go. A floor that
 * doesn't overlap, or any change while `enabled` is false, is not held and no callback runs.
 */
export function useFloorCrossfade<S>(o: CrossfadeOptions<S>): { outgoing: Outgoing<S> | null } {
    const latest = useLatest(o);
    const last = useRef<Held<S> | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const [outgoing, setOutgoing] = useState<Outgoing<S> | null>(null);
    const stopTimer = () => {
        if (timer.current !== null) clearTimeout(timer.current);
        timer.current = null;
    };

    /* before the paint, so the old floor is never missing for a frame */
    useLayoutEffect(() => {
        const was = last.current;
        const now = latest.current;
        if (!was || was.layer.id === now.layer.id) return;
        stopTimer();
        const transition = now.enabled
            ? floorTransition(was.layer, now.layer, now.viewBox)
            : ({ kind: 'apart' } as const);
        if (transition.kind === 'apart') {
            setOutgoing(null);
            return;
        }
        now.onSwitch(was.layer, now.layer, transition);
        if (now.reducedMotion) {
            setOutgoing(null);
            now.onSettled(now.layer);
            return;
        }
        setOutgoing({ ...was, transform: outgoingTransform(was.layer, now.layer, now.viewBox) });
        timer.current = setTimeout(() => {
            timer.current = null;
            setOutgoing(null);
            latest.current.onSettled(latest.current.layer);
        }, FADE_MS);
    }, [o.layer.id, latest]);

    /* after the one above, which reads what the last commit drew */
    useLayoutEffect(() => {
        last.current = { layer: o.layer, snapshot: o.snapshot };
    });

    useEffect(() => stopTimer, []);
    return { outgoing };
}
