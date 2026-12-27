import { useRef, type MouseEvent, type TouchEvent } from 'react';
import { LONG_PRESS_MS, LONG_PRESS_SLOP_PX } from '../hooks/useMapGestures.js';

/**
 * The way to a pin's card when its tap goes elsewhere (an exit that opens its map, MAP-518): a
 * long press or a right click. The tap after a long press that opened the card does nothing.
 */
export function useHoldForCard(onCard: (() => void) | undefined) {
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const held = useRef(false);
    const start = useRef<{ x: number; y: number } | null>(null);
    if (!onCard) return null;
    const stop = () => clearTimeout(timer.current);
    return {
        /** true once, when the click that follows a hold is to be ignored */
        tookHold: () => {
            const was = held.current;
            held.current = false;
            return was;
        },
        handlers: {
            onContextMenu: (e: MouseEvent) => {
                e.preventDefault();
                e.stopPropagation();
                onCard();
            },
            onTouchStart: (e: TouchEvent) => {
                held.current = false;
                stop();
                const first = e.touches[0];
                start.current = first ? { x: first.clientX, y: first.clientY } : null;
                if (e.touches.length > 1) return;
                timer.current = setTimeout(() => {
                    held.current = true;
                    onCard();
                }, LONG_PRESS_MS);
            },
            /* the Map's own allowance: a finger held still wanders a little, a second one ends it */
            onTouchMove: (e: TouchEvent) => {
                const t = e.touches[0];
                const from = start.current;
                if (e.touches.length > 1 || !t || !from) return stop();
                if (Math.hypot(t.clientX - from.x, t.clientY - from.y) > LONG_PRESS_SLOP_PX) stop();
            },
            onTouchEnd: stop,
            onTouchCancel: stop,
        },
    };
}
