import { useEffect, useState } from 'react';
import type { ConsentAnswer, ConsentPrompt, ConsentState } from '../session/consent-messages.js';
import { WORDS } from '../session/consent-words.js';

/*
 * The first-time read prompt (docs/specs/settings.md, SETTINGS-107, 110, 111, 112), first
 * on Settings → Plugins, above the cards (SETTINGS-174). The daemon sends facts; every word is the
 * core's (consent-words.ts).
 * The game's, plugin's, build's and program's names are text in their own slots. A screen that
 * may not change settings gets the same question without buttons, and the daemon sends it no
 * file path, so the File line is simply absent there.
 */

function Line({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <p className="consent-line">
            <strong>{label}</strong> {children}
        </p>
    );
}

function Warnings({
    prompt,
    only,
}: {
    prompt: ConsentPrompt;
    only: (w: ConsentPrompt['warnings'][number]) => boolean;
}) {
    return (
        <>
            {prompt.warnings.filter(only).map(w => (
                <p key={JSON.stringify(w)} className="plugin-job-note is-error consent-warning">
                    {WORDS.warning(w, prompt.plugin.name, prompt.game.name)}
                </p>
            ))}
        </>
    );
}

/* a warning sits under the line it is about: where the file is, how it started, which build */
const ABOUT_FILE = (w: ConsentPrompt['warnings'][number]) =>
    w.kind === 'outside-game-folders' || w.kind === 'hidden-in-home';
const ABOUT_STARTED = (w: ConsentPrompt['warnings'][number]) => w.kind === 'found-running';
const ABOUT_BUILD = (w: ConsentPrompt['warnings'][number]) => w.kind === 'build-not-listed';
const ABOUT_PROGRAM = (w: ConsentPrompt['warnings'][number]) => w.kind === 'also-wanted';

function Facts({ prompt }: { prompt: ConsentPrompt }) {
    const matched = prompt.build ? WORDS.matched(prompt.build.matchedBy) : null;
    return (
        <>
            <Line label={WORDS.labelProgram}>
                <code>
                    {WORDS.program(prompt.program.name ?? WORDS.unknownProgram, prompt.program.pid)}
                </code>
            </Line>
            <Warnings prompt={prompt} only={ABOUT_PROGRAM} />
            {prompt.file !== null && (
                <Line label={WORDS.labelFile}>
                    <code>{prompt.file}</code>
                </Line>
            )}
            <Warnings prompt={prompt} only={ABOUT_FILE} />
            {prompt.build && (
                <Line label={WORDS.labelBuild}>
                    {prompt.build.name}
                    {matched !== null && ` (${matched})`}
                </Line>
            )}
            <Warnings prompt={prompt} only={ABOUT_BUILD} />
            <Line label={WORDS.labelStarted}>{WORDS.started[prompt.started]}</Line>
            <Warnings prompt={prompt} only={ABOUT_STARTED} />
        </>
    );
}

function Everything({ prompt }: { prompt: ConsentPrompt }) {
    return (
        <>
            <p className="plugin-job-note">
                {WORDS.wantsMore(prompt.plugin.name, prompt.plugin.version)}
            </p>
            <ul className="consent-builds">
                {prompt.builds.map(b => (
                    <li key={b.id}>
                        {b.isNew ? <strong>{WORDS.listed(b.name)}</strong> : WORDS.listed(b.name)}
                    </li>
                ))}
            </ul>
        </>
    );
}

/** One prompt. `onAnswer` rejects with the daemon's reason when the answer isn't taken. */
export function ConsentDialog({
    prompt,
    onAnswer,
    quiet = false,
    popup = false,
}: {
    prompt: ConsentPrompt;
    onAnswer: (promptId: string, answer: ConsentAnswer) => Promise<void>;
    /** the question has just appeared or moved: its buttons take no tap yet (SETTINGS-176) */
    quiet?: boolean;
    /** drawn in a pop-up (FIRSTRUN-16): Allow is the main button, each a finger's size */
    popup?: boolean;
}) {
    const [problem, setProblem] = useState<string | null>(null);
    const answer = (a: ConsentAnswer) =>
        onAnswer(prompt.promptId, a).then(
            () => setProblem(null),
            (e: unknown) => setProblem(e instanceof Error ? e.message : String(e)),
        );
    const again = prompt.kind === 'update';
    return (
        <section
            className={popup ? 'consent-dialog consent-popup' : 'plugin-reading consent-dialog'}
            data-consent-plugin={prompt.plugin.id}
            aria-label={WORDS.title(prompt.game.name)}
        >
            <div className="sec-kicker">
                <span>
                    {again ? WORDS.titleAgain(prompt.game.name) : WORDS.title(prompt.game.name)}
                </span>
            </div>
            {again ? (
                <Everything prompt={prompt} />
            ) : (
                <>
                    <p className="plugin-job-note">
                        {WORDS.wants(prompt.plugin.name, prompt.plugin.version)}
                    </p>
                    <Facts prompt={prompt} />
                </>
            )}
            {prompt.canAnswer ? (
                <p className={popup ? 'connect-actions' : 'consent-buttons'}>
                    <button
                        type="button"
                        className={popup ? 'spot-action-btn primary' : 'text-link-btn'}
                        disabled={quiet}
                        onClick={() => void answer('allow')}
                    >
                        {WORDS.allow}
                    </button>{' '}
                    <button
                        type="button"
                        className="text-link-btn"
                        disabled={quiet}
                        onClick={() => void answer('not-now')}
                    >
                        {WORDS.notNow}
                    </button>{' '}
                    <button
                        type="button"
                        className="text-link-btn"
                        disabled={quiet}
                        onClick={() => void answer('never')}
                    >
                        {WORDS.never}
                    </button>
                </p>
            ) : (
                <p className="plugin-job-note">{WORDS.readOnly}</p>
            )}
            {problem !== null && (
                <p className="plugin-job-note is-error" role="alert">
                    {WORDS.answerFailed(problem)}
                </p>
            )}
        </section>
    );
}

/* a screen with no way to answer has no buttons either (the daemon sends canAnswer false) */
const NO_ANSWER = () => Promise.reject(new Error('this screen cannot answer'));

export const promptsOf = (consent: ConsentState | null | undefined) => consent?.prompts ?? [];

/** How long after the questions change a tap is not taken as an answer (SETTINGS-176): longer than
 * a finger takes to land on what it saw a moment ago. */
export const QUIET_MS = 600;

/** True from the first render, and again whenever `key` changes, until `QUIET_MS` have passed. */
function useQuietAfter(key: string): boolean {
    const [seen, setSeen] = useState(key);
    const [quiet, setQuiet] = useState(true);
    /* in the render the change is seen in, so no tap lands between it and an effect */
    if (seen !== key) {
        setSeen(key);
        setQuiet(true);
    }
    useEffect(() => {
        const timer = window.setTimeout(() => setQuiet(false), QUIET_MS);
        return () => window.clearTimeout(timer);
    }, [key]);
    return quiet;
}

/** SETTINGS-174: every question, as Settings → Plugins shows them above the cards. */
export function ConsentDialogs(props: {
    prompts: ConsentState['prompts'];
    onAnswer?: (promptId: string, answer: ConsentAnswer) => Promise<void>;
}) {
    const quiet = useQuietAfter(props.prompts.map(p => p.promptId).join(' '));
    return props.prompts.map(p => (
        <ConsentDialog
            key={p.promptId}
            prompt={p}
            onAnswer={props.onAnswer ?? NO_ANSWER}
            quiet={quiet}
        />
    ));
}
