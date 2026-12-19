import { useEffect, useRef, useState } from 'react';
import { ENGINE_PIN, type EnginePin } from './engineBuild.js';
import {
    FULL_SPEED_TICS,
    START_MESSAGE,
    focusFromEngine,
    ticsFromEngine,
} from './engineMessages.js';
import { engineBridge } from './engineBridge.js';
import { LiveStatusLine } from './LiveStatusLine.js';
import { PlayPanel, useReleaseOnOutsidePress } from './PlayPanel.js';
import { useEngineState } from './useEngineState.js';
import type { EngineState } from './engineInfo.js';
import { keyEvent, TOUCH_KEYS, type TouchKey } from './touchControls.js';

/** What the page says in the frame's place when there is no frame. */
function EngineNote(props: { engine: EngineState }) {
    const { engine } = props;
    return (
        <p className="demo-engine-note" role="status">
            {engine.state === 'loading' && 'Loading the engine…'}
            {engine.state === 'absent' &&
                'The game engine is not part of this build of the demo: the page shows a recorded session of Freedoom, E1M1.'}
            {engine.state === 'broken' && `The engine could not be started: ${engine.message}`}
            {engine.state === 'refused' &&
                `The engine was not started: ${engine.message}. The page reads one build of it only.`}
        </p>
    );
}

/** What is on screen: what the game is (only when it is there), its speed, and what the app reads. */
function ScreenStrip(props: { ready: boolean; tics: number | null }) {
    return (
        <div className="demo-strip">
            {props.ready && (
                <div>
                    <strong>What you are seeing</strong>A real game engine, built from its source.
                </div>
            )}
            <div>
                <p className="demo-readout" aria-live="off" data-testid="tics">
                    {props.tics === null
                        ? 'Engine speed: no reading yet'
                        : `Engine speed: ${props.tics} of ${FULL_SPEED_TICS} tics/s`}
                </p>
            </div>
            <div>
                <LiveStatusLine />
            </div>
        </div>
    );
}

function TouchPad(props: { press: (k: TouchKey, type: 'keydown' | 'keyup') => void }) {
    const { press } = props;
    return (
        <div className="demo-touch" role="group" aria-label="Touch controls">
            {TOUCH_KEYS.map(k => (
                <button
                    key={k.id}
                    type="button"
                    className="demo-touch-key"
                    data-key={k.id}
                    onPointerDown={() => press(k, 'keydown')}
                    onPointerUp={() => press(k, 'keyup')}
                    onPointerCancel={() => press(k, 'keyup')}
                    onPointerLeave={e => e.buttons > 0 && press(k, 'keyup')}
                >
                    {k.label}
                </button>
            ))}
        </div>
    );
}

/** The game: Freedoom in Chocolate Doom in a framed stage, Start and the keyboard hint, what is on screen, touch controls. */
export function EnginePane(props: { pin?: EnginePin }) {
    const pin = props.pin ?? ENGINE_PIN;
    const frame = useRef<HTMLIFrameElement>(null);
    const engine = useEngineState(pin);
    const [tics, setTics] = useState<number | null>(null);
    const [focused, setFocused] = useState(false);

    useEffect(() => {
        const onMessage = (ev: MessageEvent): void => {
            const from = frame.current?.contentWindow ?? null;
            const t = ticsFromEngine(ev, from, window.location.origin);
            if (t !== undefined) setTics(t);
            const f = focusFromEngine(ev, from, window.location.origin);
            if (f !== undefined) setFocused(f);
        };
        window.addEventListener('message', onMessage);
        return () => window.removeEventListener('message', onMessage);
    }, []);

    /* the engine starts on its title screen and plays its demo reels; a new game only on this */
    const start = (): void => {
        frame.current?.contentWindow?.postMessage(START_MESSAGE, window.location.origin);
        /* the keys go to the game now, without another click */
        frame.current?.focus();
        frame.current?.contentWindow?.focus();
    };

    useReleaseOnOutsidePress(frame);

    const press = (k: TouchKey, type: 'keydown' | 'keyup'): void => {
        frame.current?.contentDocument?.dispatchEvent(keyEvent(k, type));
    };

    return (
        <section
            className="demo-engine"
            id="game"
            aria-labelledby="game-title"
            data-engine={engine.state}
        >
            <h2 id="game-title" className="demo-h2">
                The game
            </h2>
            <p className="demo-cap">Freedoom, running in your browser.</p>
            <p className="demo-content-note" data-testid="content-note">
                <strong>Contains cartoon violence</strong>: Freedoom is a Doom-style shooter.
            </p>
            <div className="demo-stage">
                {engine.state === 'ready' ? (
                    <iframe
                        ref={frame}
                        className="demo-engine-frame"
                        title="Freedoom in Chocolate Doom"
                        src="engine/index.html"
                        onLoad={() => {
                            const win = frame.current?.contentWindow;
                            if (win) engineBridge.publish({ window: win, info: engine.info });
                        }}
                        referrerPolicy="no-referrer"
                        allow="fullscreen"
                    />
                ) : (
                    <EngineNote engine={engine} />
                )}
            </div>
            {engine.state === 'ready' && (
                <PlayPanel focused={focused} ready={tics !== null} onStart={start} />
            )}
            <ScreenStrip ready={engine.state === 'ready'} tics={tics} />
            {engine.state === 'ready' && <TouchPad press={press} />}
        </section>
    );
}
