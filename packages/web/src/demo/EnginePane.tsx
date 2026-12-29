import { useEffect, useRef, useState, type RefObject } from 'react';
import { ENGINE_PIN, type EnginePin } from './engineBuild.js';
import {
    START_MESSAGE,
    fileMessage,
    fileWantedByEngine,
    focusFromEngine,
    soundMessage,
    stoppedFromEngine,
    ticsFromEngine,
} from './engineMessages.js';
import { engineBridge } from './engineBridge.js';
import { ENGINE_JS_PATH, ENGINE_WASM_PATH } from './engineGuard.js';
import type { FileSizes } from './downloads.js';
import { loadSteps } from './loadSteps.js';
import { StageProgress } from './StageProgress.js';
import { LiveStatusLine } from './LiveStatusLine.js';
import { PlayPanel, useReleaseOnOutsidePress } from './PlayPanel.js';
import { tellGameHasKeys } from './stage.js';
import { useEngineState } from './useEngineState.js';
import type { EngineState } from './engineInfo.js';

/** What the page says in the frame's place when there is no engine to show. */
function EngineNote(props: { engine: EngineState }) {
    const { engine } = props;
    return (
        <p className="demo-engine-note" role="status">
            {engine.state === 'absent' &&
                'The game engine is not part of this build of the demo: the page shows a recorded session of Freedoom, E1M1.'}
            {engine.state === 'broken' && `The engine could not be started: ${engine.message}`}
            {engine.state === 'refused' &&
                `The engine was not started: ${engine.message}. The page reads one build of it only.`}
        </p>
    );
}

/** The engine's loading steps (DEMO-32): its files through once read and checked, the engine
 * through when its frame first reports; with no engine both are skipped. */
function useEngineStep(engine: EngineState, running: boolean, failed: boolean): void {
    useEffect(() => {
        if (engine.state === 'absent') {
            loadSteps.set('engineFiles', 'skipped');
            loadSteps.set('engine', 'skipped');
        } else if (engine.state === 'broken' || engine.state === 'refused') {
            loadSteps.set('engineFiles', 'failed');
            loadSteps.set('engine', 'failed');
        } else if (engine.state === 'ready') {
            loadSteps.set('engineFiles', 'done');
            loadSteps.set('engine', failed ? 'failed' : running ? 'done' : 'working');
        }
    }, [engine.state, running, failed]);
}

/** What the engine's frame needs of the page: the sizes the build measured (for the progress of
 * the engine's files) and the game's files, downloaded once (DEMO-35). */
export interface EngineFiles {
    sizes: FileSizes;
    /** where the game's files download from, for their progress on the stage */
    gamePaths: readonly string[];
    /** the game file's bytes by its name, or null when the page has none of that name */
    gameFile(name: string): Promise<ArrayBuffer> | null;
}

/** Answers the frame's ask for a game file with its bytes once they are in; a file the page has
 * not, or one that failed to download, is the engine's problem, said in its place. */
function useGameFileAnswers(
    frame: RefObject<HTMLIFrameElement | null>,
    files: EngineFiles,
    onProblem: (problem: string) => void,
): void {
    useEffect(() => {
        const onMessage = (ev: MessageEvent): void => {
            const win = frame.current?.contentWindow ?? null;
            const name = fileWantedByEngine(ev, win, window.location.origin);
            if (name === undefined || !win) return;
            const bytes = files.gameFile(name);
            if (!bytes) {
                onProblem(`the engine asked for ${name}, which this page does not have`);
                return;
            }
            bytes.then(
                got => win.postMessage(fileMessage(name, got), window.location.origin),
                (e: unknown) =>
                    onProblem(
                        `the game's files could not be downloaded: ${e instanceof Error ? e.message : String(e)}`,
                    ),
            );
        };
        window.addEventListener('message', onMessage);
        return () => window.removeEventListener('message', onMessage);
    }, [frame, files, onProblem]);
}

/** What the frame reports, from its own window only: running (its first tics), stopped (or never
 * got its game: the step fails, not hangs, and the frame's own words show), and keyboard focus. */
function useFrameReports(frame: RefObject<HTMLIFrameElement | null>) {
    const [running, setRunning] = useState(false);
    const [stopped, setStopped] = useState(false);
    const [focused, setFocused] = useState(false);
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
    }, [frame]);
    return { running, stopped, focused };
}

function GameHead() {
    return (
        <div className="demo-col-head">
            <h2 id="game-title" className="demo-h2">
                The game
            </h2>
            <p className="demo-cap">Freedoom, running in your browser.</p>
            <p className="demo-content-note" data-testid="content-note">
                <strong>Contains violence</strong>: Freedoom is a Doom-style shooter.
            </p>
        </div>
    );
}

/** A new game: the engine starts on its title screen and plays its demo reels, and leaves them only
 * on this. The keys go to the game now, without another click. */
function startGame(frame: HTMLIFrameElement | null): void {
    frame?.contentWindow?.postMessage(START_MESSAGE, window.location.origin);
    frame?.focus();
    frame?.contentWindow?.focus();
}

/** On the front page's screens (SITE-25) "Play it now" was the visitor's Start, and the page around
 * this one is told when the game has the keyboard. */
function useStage(
    onStage: boolean,
    frame: RefObject<HTMLIFrameElement | null>,
    { running, focused }: { running: boolean; focused: boolean },
): void {
    useEffect(() => {
        if (onStage && running) startGame(frame.current);
    }, [onStage, frame, running]);
    useEffect(() => {
        if (onStage && focused) tellGameHasKeys();
    }, [onStage, focused]);
}

/** The game: Freedoom in Chocolate Doom in a framed stage, Start, Sound and the keyboard hint. */
export function EnginePane(props: { pin?: EnginePin; files: EngineFiles; onStage?: boolean }) {
    const { onStage = false } = props;
    const pin = props.pin ?? ENGINE_PIN;
    const frame = useRef<HTMLIFrameElement>(null);
    const engine = useEngineState(pin, props.files.sizes);
    const { running, stopped, focused } = useFrameReports(frame);
    /* the page could not give the frame its file: said over the frame, which can't know why */
    const [fileProblem, setFileProblem] = useState<string | null>(null);
    useGameFileAnswers(frame, props.files, setFileProblem);
    /* off until the visitor turns it on here: never on a tap on the game (DEMO-33) */
    const [soundOn, setSoundOn] = useState(false);
    useEngineStep(engine, running, stopped || fileProblem !== null);

    const tell = (message: object): void =>
        frame.current?.contentWindow?.postMessage(message, window.location.origin);

    const start = (): void => startGame(frame.current);
    useStage(onStage, frame, { running, focused });
    const toggleSound = (): void => {
        tell(soundMessage(!soundOn));
        setSoundOn(!soundOn);
    };

    useReleaseOnOutsidePress(frame);

    /* the live reader is given the engine once it runs (its first report), not when its frame
     * loads: before, its memory holds no game yet, while the frame waits for its files */
    const info = engine.state === 'ready' ? engine.info : null;
    useEffect(() => {
        const win = frame.current?.contentWindow;
        if (running && info && win) engineBridge.publish({ window: win, info });
    }, [running, info]);

    return (
        <section
            className="demo-engine"
            id="game"
            aria-labelledby="game-title"
            data-engine={engine.state}
        >
            <GameHead />
            <div className="demo-stage">
                {engine.state === 'loading' && (
                    <StageProgress
                        title="Loading the engine…"
                        paths={[ENGINE_WASM_PATH, ENGINE_JS_PATH, ...props.files.gamePaths]}
                        sizes={props.files.sizes}
                    />
                )}
                {engine.state === 'ready' && !running && !stopped && (
                    <StageProgress
                        title="Starting the game…"
                        paths={props.files.gamePaths}
                        sizes={props.files.sizes}
                        problem={fileProblem}
                    />
                )}
                {engine.state === 'ready' ? (
                    <iframe
                        ref={frame}
                        className="demo-engine-frame"
                        title="Freedoom in Chocolate Doom"
                        src="engine/index.html"
                        onLoad={() => {
                            /* a frame that loads again starts muted: tell it what the button says */
                            tell(soundMessage(soundOn));
                        }}
                        referrerPolicy="no-referrer"
                        allow="fullscreen"
                    />
                ) : (
                    engine.state !== 'loading' && <EngineNote engine={engine} />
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
