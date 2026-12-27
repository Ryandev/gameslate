import { useEffect } from 'react';

/* SHELL-65: what a page holds back a reload for. A screen with something half done (a chat answer
 * arriving, text typed and not sent) holds while it is so; the reload goes ahead when the last
 * hold is let go. */

let holds = 0;

/** Whether any screen holds the reload now. */
export function reloadIsHeld(): boolean {
    return holds > 0;
}

/** Holds the reload for as long as `held` is true and the caller is mounted. */
export function useReloadHold(held: boolean): void {
    useEffect(() => {
        if (!held) return undefined;
        holds += 1;
        return () => {
            holds -= 1;
        };
    }, [held]);
}
