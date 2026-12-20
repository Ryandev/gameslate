import { useEffect, useState, useSyncExternalStore, type RefObject } from 'react';
import { engineBridge } from './engineBridge.js';

/** The keys, named plainly (DEMO-31): the game is played with the keyboard only. */
export const KEYS_HINT =
    'arrows or W A S D to move, Ctrl to fire, Space to open doors, Shift to run';

/** The hint under the button: what the keyboard does, or how to get it (DEMO-30, DEMO-31). */
export function keyboardHint(
    focused: boolean,
    busy: boolean,
    touch = false,
    running = true,
): string {
    /* no touch pad: on a phone the game is to watch, and playing needs a keyboard */
    if (touch && !focused)
        return 'Watch the demo here, or press Start playing; you play with a keyboard.';
    /* still downloading or starting: nothing on the stage to click yet (#94's UI review) */
    if (!running) return `When the game starts, click it to play with the keyboard: ${KEYS_HINT}.`;
    if (focused)
        return `Keyboard on the game: ${KEYS_HINT}, 1-7 for weapons, Esc for the game menu. Click outside or press Tab to give it back.`;
    if (busy) return `Click the game to play with the keyboard: ${KEYS_HINT}.`;
    return `The game is showing its title and demos. Click it to play with the keyboard: ${KEYS_HINT}.`;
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

/** A speaker, with sound waves when on and a cross when off. */
function SpeakerIcon(props: { on: boolean }) {
    return (
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
            <path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" />
            {props.on ? (
                <path
                    d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                />
            ) : (
                <path
                    d="M16 9l6 6M22 9l-6 6"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                />
            )}
        </svg>
    );
}

const COARSE = '(pointer: coarse)';
/** Whether the visitor points with a finger, as the browser reports it (DEMO-31). */
function useCoarsePointer(): boolean {
    const [coarse, setCoarse] = useState(() => window.matchMedia(COARSE).matches);
    useEffect(() => {
        const query = window.matchMedia(COARSE);
        const changed = (): void => setCoarse(query.matches);
        query.addEventListener('change', changed);
        return () => query.removeEventListener('change', changed);
    }, []);
    return coarse;
}

/**
 * The game's sound (DEMO-33): a toggle of its own, off to start with. Its name stays "Sound";
 * whether it is on is its pressed state, its icon and the word beside it.
 */
export function SoundButton(props: { on: boolean; onToggle: () => void }) {
    return (
        <button
            type="button"
            className="demo-sound"
            data-testid="sound"
            aria-pressed={props.on}
            onClick={props.onToggle}
        >
            <SpeakerIcon on={props.on} />
            <span>Sound</span>
            <span className="demo-sound-state" aria-hidden="true">
                {props.on ? 'on' : 'off'}
            </span>
        </button>
    );
}

/**
 * Start playing, and what the keyboard is doing. The game starts on its title screen; the button
 * walks its menu to a new game. It is there once the engine is running (before that its keys are
 * not heard), says "Starting…" while the menu is walked and "Playing" in a level, and is back
 * when the game returns to its title screen (End Game, say).
 */
export function PlayPanel(props: {
    focused: boolean;
    ready: boolean;
    onStart: () => void;
    soundOn: boolean;
    onSound: () => void;
}) {
    const status = useSyncExternalStore(engineBridge.subscribe, engineBridge.status);
    /* the phase, not the place: an attract demo plays a real level on the title screen */
    const phase = status.state === 'running' ? status.last?.phase : undefined;
    const playing = phase !== undefined && phase !== 'title';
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
    const coarse = useCoarsePointer();
    return (
        <div className="demo-play">
            <div className="demo-play-row">
                <button
                    type="button"
                    className="demo-start"
                    data-playing={playing}
                    data-testid="start-playing"
                    onClick={() => {
                        setStarting(true);
                        props.onStart();
                    }}
                    disabled={!props.ready || playing || starting}
                >
                    {label}
                </button>
                <SoundButton on={props.soundOn} onToggle={props.onSound} />
            </div>
            <p className="demo-keys" data-testid="keyboard-hint" data-focused={props.focused}>
                {keyboardHint(props.focused, playing || starting, coarse, props.ready)}
            </p>
        </div>
    );
}
