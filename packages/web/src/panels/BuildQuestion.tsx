import { useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuietAfter } from '../hooks/useQuietAfter.js';
import { FileLines } from './PluginFiles.js';
import { holdTab, inertAllBut } from './SpoilerFirstOpen.js';
import {
    BUILD_TIME_WORDS,
    pressBuild,
    type BuildQuestionFacts,
    type BuildApi,
} from './buildQuestionRules.js';

/*
 * "Build the maps for <game>?" (docs/specs/first-run.md, FIRSTRUN-10 to 15): the second question of
 * a game's first run, after the read question's Allow, a pop-up for a screen that may answer. What
 * it will read is FILES-06's own words, the time is fixed words, and one press of Build maps does
 * what the cog's three steps do, for exactly the files shown. Not now is remembered for the game by
 * the PC. A screen that may not answer, and a game whose files are not found, are told on the Map
 * (MapQuestionNote), never in a pop-up that blocks the way to what it points at.
 */

/** What a yes leaves behind, said plainly (FIRSTRUN-14). */
export const BUILD_LEAVES =
    'These files stay allowed for this plugin and map building stays on, so GameSlate may build maps by itself for any of its games that has none. You can turn that off in Settings.';

type AskFacts = Extract<BuildQuestionFacts, { kind: 'ask' }>;

/** What the card is about: a new plugin, game or set of files is a new question, so its buttons
 * start again (and wait out the quiet time) rather than being the same buttons as before. */
export const questionKey = (facts: AskFacts): string =>
    [
        facts.plugin.id,
        facts.game.id,
        ...facts.plugin.files.grants.map(g => `${g.folder}\n${g.pattern}`),
    ].join('\n');

function Question(props: { facts: AskFacts; api: BuildApi; titleId: string; onAway: () => void }) {
    const { plugin, game } = props.facts;
    const quiet = useQuietAfter(questionKey(props.facts));
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const run = (act: () => Promise<void>) => {
        setBusy(true);
        setProblem(null);
        act().then(
            () => setBusy(false),
            (e: unknown) => {
                setBusy(false);
                setProblem(e instanceof Error ? e.message : String(e));
            },
        );
    };
    const off = busy || quiet;
    return (
        <>
            <h2 id={props.titleId}>Build the maps for {game.title}?</h2>
            <FileLines lines={plugin.files.lines} problem={plugin.files.problem} />
            <p className="connect-line">{BUILD_TIME_WORDS}</p>
            <p className="connect-line">{BUILD_LEAVES}</p>
            {problem && (
                <p className="connect-problem" role="alert">
                    {problem}
                </p>
            )}
            <div className="connect-actions">
                {!plugin.files.problem && (
                    <button
                        type="button"
                        className="spot-action-btn primary"
                        disabled={off}
                        onClick={() => run(() => pressBuild(props.api, props.facts))}
                    >
                        Build maps
                    </button>
                )}
                <button
                    type="button"
                    className="text-link-btn"
                    disabled={off}
                    onClick={() => run(() => props.api.buildAnswer(game.id, plugin.id, true))}
                >
                    Not now
                </button>
                {problem && (
                    /* a Not now that could not be kept, or a build that would not start: the
                     * question can be put away until the page is opened again */
                    <button type="button" className="text-link-btn" onClick={props.onAway}>
                        Close
                    </button>
                )}
            </div>
        </>
    );
}

/** The question for `facts`, as a pop-up over the whole app that the rest of the page waits
 * behind: for a screen that may answer it. */
export function BuildQuestion(props: { facts: AskFacts; api: BuildApi }) {
    const backdrop = useRef<HTMLDivElement>(null);
    const dialog = useRef<HTMLElement>(null);
    const id = useId();
    /* a Not now the PC could not keep, put away for now (the page opened again asks again) */
    const [away, setAway] = useState<string | null>(null);
    const key = questionKey(props.facts);
    const hidden = away === key;
    useLayoutEffect(() => {
        const node = backdrop.current;
        if (!node || hidden) return undefined;
        const undo = inertAllBut(node);
        dialog.current?.focus();
        return undo;
    }, [hidden]);
    if (hidden) return null;
    return createPortal(
        <div ref={backdrop} className="settings-backdrop">
            <section
                ref={dialog}
                className="settings-modal connect-modal build-question"
                role="dialog"
                aria-modal="true"
                aria-labelledby={`${id}-title`}
                tabIndex={-1}
                onKeyDown={holdTab}
            >
                <Question
                    key={key}
                    facts={props.facts}
                    api={props.api}
                    titleId={`${id}-title`}
                    onAway={() => setAway(key)}
                />
            </section>
        </div>,
        document.body,
    );
}
