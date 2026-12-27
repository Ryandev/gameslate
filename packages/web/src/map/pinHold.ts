import { useRef, type MouseEvent } from 'react';

const HOLD_MS = 430;

/**
 * The way to a pin's card when its tap goes elsewhere (an exit that opens its map, MAP-518): a
 * long press or a right click. The tap after a long press that opened the card does nothing.
 */
export function useHoldForCard(onCard: (() => void) | undefined) {
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const held = useRef(false);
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
            onTouchStart: () => {
                held.current = false;
                stop();
                timer.current = setTimeout(() => {
                    held.current = true;
                    onCard();
                }, HOLD_MS);
            },
            onTouchMove: stop,
            onTouchEnd: stop,
            onTouchCancel: stop,
        },
    };
}
