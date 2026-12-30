import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MapLayer } from '@mabelguide/sdk';
import {
    floorTransition,
    outgoingTransform,
    type FloorTransition,
} from '../map/floorTransition.js';
import { useLatest } from './useLatest.js';

/** How long the old floor takes to fade out over the new one: quick, never in the way. */
export const FADE_MS = 200;
/** The old floor waits for the new one's picture this long at most, then fades (MAP-437). */
export const HOLD_LIMIT_MS = 1500;

interface Held<S> {
    layer: MapLayer;
    snapshot: S;
    place: unknown;
}

/** What was drawn last, and whether its picture was whole when it was (MAP-467). */
interface Last<S> extends Held<S> {
    ready: boolean;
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
    /** which place the floor is of: a change to a floor of another place is never faded (MAP-336) */
    place: unknown;
    /** the new floor's picture is drawn (loaded); the old one is held until it is, or the limit */
    ready: boolean;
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
export function useFloorCrossfade<S>(o: CrossfadeOptions<S>): {
    outgoing: Outgoing<S> | null;
    /** the old floor is fading out (false while it waits for the new one's picture) */
    fading: boolean;
} {
    const latest = useLatest(o);
    const last = useRef<Last<S> | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const [outgoing, setOutgoing] = useState<Outgoing<S> | null>(null);
    const [fading, setFading] = useState(false);
    /* what is held now and whether it is fading: a second tap reads them (MAP-467) */
    const heldNow = useLatest({ outgoing, fading });
    const stopTimer = () => {
        if (timer.current !== null) clearTimeout(timer.current);
        timer.current = null;
    };
    /* the old floor goes out over the new one, then is let go and the view is checked */
    const startFade = () => {
        stopTimer();
        setFading(true);
        timer.current = setTimeout(() => {
            timer.current = null;
            setOutgoing(null);
            setFading(false);
            latest.current.onSettled(latest.current.layer);
        }, FADE_MS);
    };

    /* before the paint, so the old floor is never missing for a frame */
    useLayoutEffect(() => {
        const was = last.current;
        const now = latest.current;
        if (!was || was.layer.id === now.layer.id) return;
        stopTimer();
        setFading(false);
        /* a floor left before its picture was drawn is blank: the one held for it, if it still
         * is, stays the one held (MAP-467) */
        const { outgoing: awaited, fading: wasFading } = heldNow.current;
        const held = !was.ready && awaited && !wasFading ? awaited : null;
        /* back on the floor that was held: it is the one shown, nothing is held over it */
        if (held && held.layer.id === now.layer.id) {
            setOutgoing(null);
            return;
        }
        const from: Held<S> = held ?? was;
        /* from the floor held: where it lies on the new one is its own to say; the camera move
         * (onSwitch) is for the floor just left, which is the one the view is on */
        const transition =
            now.enabled && from.place === now.place
                ? floorTransition(from.layer, now.layer, now.viewBox)
                : ({ kind: 'apart' } as const);
        if (transition.kind === 'apart') {
            setOutgoing(null);
            return;
        }
        now.onSwitch(
            was.layer,
            now.layer,
            from === was ? transition : floorTransition(was.layer, now.layer, now.viewBox),
        );
        if (now.reducedMotion) {
            setOutgoing(null);
            now.onSettled(now.layer);
            return;
        }
        setOutgoing({ ...from, transform: outgoingTransform(from.layer, now.layer, now.viewBox) });
        /* held whole until the new floor's picture is drawn, or the limit, then it fades */
        timer.current = setTimeout(startFade, HOLD_LIMIT_MS);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- startFade only reads refs
    }, [o.layer.id, latest]);

    useEffect(() => {
        if (outgoing && !fading && o.ready) startFade();
        // eslint-disable-next-line react-hooks/exhaustive-deps -- startFade only reads refs
    }, [outgoing, fading, o.ready]);

    /* after the one above, which reads what the last commit drew */
    useLayoutEffect(() => {
        last.current = { layer: o.layer, snapshot: o.snapshot, place: o.place, ready: o.ready };
    });

    useEffect(() => stopTimer, []);
    return { outgoing, fading };
}
