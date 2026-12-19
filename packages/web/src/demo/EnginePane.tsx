import { useEffect, useRef, useState } from 'react';
import { ENGINE_PIN, type EnginePin } from './engineBuild.js';
import {
    START_MESSAGE,
    focusFromEngine,
    soundMessage,
    stoppedFromEngine,
    ticsFromEngine,
} from './engineMessages.js';
import { engineBridge } from './engineBridge.js';
import { loadSteps } from './loadSteps.js';
import { LiveStatusLine } from './LiveStatusLine.js';
import { PlayPanel, useReleaseOnOutsidePress } from './PlayPanel.js';
import { useEngineState } from './useEngineState.js';
import type { EngineState } from './engineInfo.js';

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

/** The engine's loading step (DEMO-32): through when its frame first reports, or when there is none. */
function useEngineStep(engine: EngineState, running: boolean, stopped: boolean): void {
    useEffect(() => {
        if (engine.state === 'absent') loadSteps.set('engine', 'skipped');
        else if (engine.state === 'broken' || engine.state === 'refused' || stopped)
            loadSteps.set('engine', 'failed');
        else if (running) loadSteps.set('engine', 'done');
    }, [engine.state, running, stopped]);
}

/** The game: Freedoom in Chocolate Doom in a framed stage, Start, Sound and the keyboard hint. */
export function EnginePane(props: { pin?: EnginePin }) {
    const pin = props.pin ?? ENGINE_PIN;
    const frame = useRef<HTMLIFrameElement>(null);
    const engine = useEngineState(pin);
    const [running, setRunning] = useState(false);
    /* the frame said its engine stopped (or never got its game): the step fails, not hangs */
    const [stopped, setStopped] = useState(false);
    const [focused, setFocused] = useState(false);
    /* off until the visitor turns it on here: never on a tap on the game (DEMO-33) */
    const [soundOn, setSoundOn] = useState(false);
    useEngineStep(engine, running, stopped);

    useEffect(() => {
        const onMessage = (ev: MessageEvent): void => {
            const from = frame.current?.contentWindow ?? null;
            if (ticsFromEngine(ev, from, window.location.origin) !== undefined) setRunning(true);
            if (stoppedFromEngine(ev, from, window.location.origin)) setStopped(true);
            const f = focusFromEngine(ev, from, window.location.origin);
            if (f !== undefined) setFocused(f);
        };
        window.addEventListener('message', onMessage);
        return () => window.removeEventListener('message', onMessage);
    }, []);

    const tell = (message: object): void =>
        frame.current?.contentWindow?.postMessage(message, window.location.origin);

    /* the engine starts on its title screen and plays its demo reels; a new game only on this */
    const start = (): void => {
        tell(START_MESSAGE);
        /* the keys go to the game now, without another click */
        frame.current?.focus();
        frame.current?.contentWindow?.focus();
    };
    const toggleSound = (): void => {
        tell(soundMessage(!soundOn));
        setSoundOn(!soundOn);
    };

    useReleaseOnOutsidePress(frame);

    return (
        <section
            className="demo-engine"
            id="game"
            aria-labelledby="game-title"
            data-engine={engine.state}
        >
            <div className="demo-col-head">
                <h2 id="game-title" className="demo-h2">
                    The game
                </h2>
                <p className="demo-cap">Freedoom, running in your browser.</p>
                <p className="demo-content-note" data-testid="content-note">
                    <strong>Contains cartoon violence</strong>: Freedoom is a Doom-style shooter.
                </p>
            </div>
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
                            /* a frame that loads again starts muted: tell it what the button says */
                            tell(soundMessage(soundOn));
                        }}
                        referrerPolicy="no-referrer"
                        allow="fullscreen"
                    />
                ) : (
                    <EngineNote engine={engine} />
                )}
            </div>
            {engine.state === 'ready' && (
                <PlayPanel
                    focused={focused}
                    ready={running}
                    onStart={start}
                    soundOn={soundOn}
                    onSound={toggleSound}
                />
            )}
            <LiveStatusLine />
        </section>
    );
}
