import { useEffect, useState, useSyncExternalStore, type RefObject } from 'react';
import { engineBridge } from './engineBridge.js';

/** The hint under the button: what the keyboard does, or how to get it (DEMO-30, DEMO-31). */
export function keyboardHint(focused: boolean, busy: boolean): string {
    if (focused)
        return 'Keyboard on the game. Click outside or press Tab to give it back. W A S D or arrows move, E or Space use, Ctrl fire, Shift run, 1-7 weapons, Esc is the game menu.';
    if (busy) return 'Click the game to use the keyboard.';
    return 'The game is showing its title and demos. Click it to play with the keyboard.';
}

/**
 * A press anywhere outside the game gives the keyboard back (DEMO-31): a click on bare page does
 * not move the focus out of a frame by itself, so the page does it.
 */
export function useReleaseOnOutsidePress(frame: RefObject<HTMLIFrameElement | null>): void {
    useEffect(() => {
        const away = (e: PointerEvent): void => {
            const f = frame.current;
            if (!f || (e.target instanceof Node && f.contains(e.target))) return;
            if (document.activeElement !== f) return;
            /* what stands focused inside the frame (the canvas, after a click on it) lets go too:
             * blurring the frame element alone leaves it there */
            /* not `instanceof`: the frame's elements belong to the frame's own realm */
            const inner: unknown = f.contentDocument?.activeElement;
            const blurInner: unknown =
                typeof inner === 'object' && inner !== null ? Reflect.get(inner, 'blur') : null;
            if (typeof blurInner === 'function') Reflect.apply(blurInner, inner, []);
            f.blur();
        };
        document.addEventListener('pointerdown', away, true);
        return () => document.removeEventListener('pointerdown', away, true);
    }, [frame]);
}

/**
 * Start playing, and what the keyboard is doing. The game starts on its title screen; the button
 * walks its menu to a new game. It is there once the engine is running (before that its keys are
 * not heard), says "Starting…" while the menu is walked and "Playing" in a level, and is back
 * when the game returns to its title screen (End Game, say).
 */
export function PlayPanel(props: { focused: boolean; ready: boolean; onStart: () => void }) {
    const status = useSyncExternalStore(engineBridge.subscribe, engineBridge.status);
    const location = status.state === 'running' ? status.last?.locationId : undefined;
    const playing = location !== undefined && location !== 'title';
    const [starting, setStarting] = useState(false);
    useEffect(() => {
        if (!starting) return;
        if (playing) {
            setStarting(false);
            return;
        }
        /* the menu walk takes about a second and a half: past this it did not take */
        const timer = setTimeout(() => setStarting(false), 6000);
        return () => clearTimeout(timer);
    }, [starting, playing]);
    const label = playing ? 'Playing' : starting ? 'Starting…' : 'Start playing';
    return (
        <div className="demo-play">
            <button
                type="button"
                className="demo-start"
                data-testid="start-playing"
                onClick={() => {
                    setStarting(true);
                    props.onStart();
                }}
                disabled={!props.ready || playing || starting}
            >
                {label}
            </button>
            <p className="demo-keys" data-testid="keyboard-hint" data-focused={props.focused}>
                {keyboardHint(props.focused, playing || starting)}
            </p>
        </div>
    );
}
