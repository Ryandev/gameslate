import { useEffect, useRef, useState } from 'react';
import { ENGINE_PIN, type EnginePin } from './engineBuild.js';
import { FULL_SPEED_TICS, ticsFromEngine } from './engineMessages.js';
import { engineBridge } from './engineBridge.js';
import { LiveStatusLine } from './LiveStatusLine.js';
import { useEngineState } from './useEngineState.js';
import { keyEvent, TOUCH_KEYS, type TouchKey } from './touchControls.js';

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

/** The engine beside the app: Freedoom in Chocolate Doom, its tic rate, touch controls, notices. */
export function EnginePane(props: { pin?: EnginePin }) {
    const pin = props.pin ?? ENGINE_PIN;
    const frame = useRef<HTMLIFrameElement>(null);
    const engine = useEngineState(pin);
    const [tics, setTics] = useState<number | null>(null);

    useEffect(() => {
        const onMessage = (ev: MessageEvent): void => {
            const t = ticsFromEngine(
                ev,
                frame.current?.contentWindow ?? null,
                window.location.origin,
            );
            if (t !== undefined) setTics(t);
        };
        window.addEventListener('message', onMessage);
        return () => window.removeEventListener('message', onMessage);
    }, []);

    const press = (k: TouchKey, type: 'keydown' | 'keyup'): void => {
        frame.current?.contentDocument?.dispatchEvent(keyEvent(k, type));
    };

    return (
        <section className="demo-engine" aria-label="Freedoom, the game">
            <p className="demo-content-note" data-testid="content-note">
                <strong>Contains cartoon violence</strong> — Freedoom, rated by its makers like the
                original Doom.
            </p>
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
                <p className="demo-engine-note" role="status">
                    {engine.state === 'loading' && 'Loading the engine…'}
                    {engine.state === 'absent' &&
                        'The game engine is not part of this build of the demo: the page shows a recorded session of Freedoom, E1M1.'}
                    {engine.state === 'broken' &&
                        `The engine could not be started: ${engine.message}`}
                    {engine.state === 'refused' &&
                        `The engine was not started: ${engine.message}. The page reads one build of it only.`}
                </p>
            )}
            <p className="demo-readout" aria-live="off" data-testid="tics">
                {tics === null
                    ? 'Engine speed: no reading yet'
                    : `Engine speed: ${tics} of ${FULL_SPEED_TICS} tics/s`}
            </p>
            <LiveStatusLine />
            {engine.state === 'ready' && <TouchPad press={press} />}
            <p className="demo-notices">
                Freedoom is free software under the BSD licence:{' '}
                <a href="licences/COPYING-freedoom.txt">notice</a>,{' '}
                <a href="licences/freedoom-CREDITS.txt">credits</a>. The engine, Chocolate Doom for
                WebAssembly, is GPL-2: <a href="licences/GPL-2.0.txt">licence</a>,{' '}
                <a href="licences/SOURCE-OFFER.txt">source offer</a>. GameSlate is MIT:{' '}
                <a href="https://github.com/Ryandev/gameslate">source</a>; the plugin that reads the
                game carries code from other projects:{' '}
                <a href="licences/idtech1-plugin-THIRD_PARTY_LICENSES.txt">licences</a>,{' '}
                <a href="licences/idtech1-plugin-THIRD_PARTY_NOTICES.md">notices</a>. The sandbox
                that runs the plugin is QuickJS, MIT:{' '}
                <a href="licences/quickjs-emscripten-LICENSE.txt">licence</a>. This page sends
                nothing anywhere.
            </p>
        </section>
    );
}
