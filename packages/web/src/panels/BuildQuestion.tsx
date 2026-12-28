import { useId, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useQuietAfter } from '../hooks/useQuietAfter.js';
import { FileLines } from './PluginFiles.js';
import { holdTab, inertAllBut } from './SpoilerFirstOpen.js';
import { useHeldPress, type HeldPress } from './useHeldPress.js';
import {
    BUILD_MEANWHILE,
    foundFirst,
    pressBuild,
    NOT_HERE_ALLOWED_LATER,
    splitLines,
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

export type AskFacts = Extract<BuildQuestionFacts, { kind: 'ask' }>;

/** What the card is about: a new plugin, game or set of files is a new question, so its buttons
 * start again (and wait out the quiet time) rather than being the same buttons as before. */
export const questionKey = (facts: AskFacts): string =>
    [
        facts.plugin.id,
        facts.game.id,
        facts.found?.id ?? '',
        ...facts.plugin.files.grants.map(g => `${g.folder}\n${g.pattern}`),
    ].join('\n');

/** The lines the yes covers: the folders on this PC in full, the running game's own folder among
 * them, and the plugin's other folders under one closed line, none dropped (FIRSTRUN-93). */
function QuestionLines(props: { facts: AskFacts }) {
    const { plugin, found, folder } = props.facts;
    const { here, elsewhere } = splitLines(plugin.files.lines, plugin.files.notHere);
    return (
        <>
            <FileLines
                lines={foundFirst([...(found?.lines ?? []), ...here], folder)}
                problem={plugin.files.problem}
            />
            {elsewhere.length > 0 && (
                <details className="plugin-files">
                    <summary className="plugin-job-note">
                        {elsewhere.length} more {elsewhere.length === 1 ? 'folder' : 'folders'} it
                        looks in, none found on this PC; {NOT_HERE_ALLOWED_LATER}
                    </summary>
                    <FileLines lines={elsewhere} intro={false} />
                </details>
            )}
        </>
    );
}

function Question(props: {
    facts: AskFacts;
    api: BuildApi;
    press: HeldPress<AskFacts>;
    titleId: string;
    onAway: () => void;
}) {
    const { plugin, game, found, folder } = props.facts;
    const quiet = useQuietAfter(questionKey(props.facts));
    const { held, run } = props.press;
    const problem = held?.problem ?? null;
    const off = held?.busy === true || quiet;
    return (
        <>
            <h2 id={props.titleId}>Build the maps for {game.title}?</h2>
            {found && (
                /* the folder as the PC names it to a screen it may tell (GAMEDIR-07): text, in an
                 * element of its own, like the file lines' folders */
                <p className="connect-line">
                    Found a folder for {game.title}:{' '}
                    <span className="plugin-files-folder">{folder}</span>. Build maps agrees to read
                    the files below from it, and GameSlate remembers it for {game.title}.
                </p>
            )}
            <QuestionLines facts={props.facts} />
            <p className="connect-line">{BUILD_MEANWHILE}</p>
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
                        onClick={() => {
                            /* run settles with the PC's reason, which the question shows: nothing more to do */
                            run(props.facts, f => pressBuild(props.api, f)).then(NOTHING, NOTHING);
                        }}
                    >
                        Build maps
                    </button>
                )}
                <button
                    type="button"
                    className="text-link-btn"
                    disabled={off}
                    onClick={() => {
                        run(props.facts, () =>
                            props.api.buildAnswer(game.id, plugin.id, true),
                        ).then(NOTHING, NOTHING);
                    }}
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

const NOTHING = (): void => undefined;

/** The question for `facts`, as a pop-up over the whole app that the rest of the page waits
 * behind: for a screen that may answer it. */
export function BuildQuestion(props: {
    facts: AskFacts;
    api: BuildApi;
    onAway?: () => void;
    /** the press, held by whoever keeps the question up as the PC's list changes (FIRSTRUN-91) */
    press?: HeldPress<AskFacts>;
}) {
    const own = useHeldPress<AskFacts>();
    const press = props.press ?? own;
    const backdrop = useRef<HTMLDivElement>(null);
    const dialog = useRef<HTMLElement>(null);
    const id = useId();
    const key = questionKey(props.facts);
    useLayoutEffect(() => {
        const node = backdrop.current;
        if (!node) return undefined;
        const undo = inertAllBut(node);
        dialog.current?.focus();
        return undo;
    }, []);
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
                    press={press}
                    titleId={`${id}-title`}
                    onAway={() => {
                        press.clear();
                        (props.onAway ?? NOTHING)();
                    }}
                />
            </section>
        </div>,
        document.body,
    );
}
