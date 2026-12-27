import { useState } from 'react';
import type { AppModel } from '../hooks/useAppModel.js';
import { useBuildQuestionMemory, type BuildQuestionMemory } from '../hooks/useBuildQuestion.js';
import { usePlugins, type PluginsApi } from '../hooks/usePlugins.js';
import { FileLines } from './PluginFiles.js';
import {
    ANSWER_ELSEWHERE,
    BUILD_TIME_WORDS,
    FILES_NOT_FOUND,
    pressBuild,
    questionFor,
    type BuildQuestionFacts,
} from './buildQuestionRules.js';

/*
 * "Build the maps for <game>?" (docs/specs/first-run.md, FIRSTRUN-10 to 15): the second question of
 * a game's first run, after the read question's Allow. What it will read is FILES-06's own words,
 * the time is fixed words, and one press of Build maps does what the cog's three steps do, for
 * exactly the files shown. Not now is remembered for the game by the PC.
 */

/** What a yes leaves behind, said plainly (FIRSTRUN-14). */
export const BUILD_LEAVES =
    'These files stay allowed for this plugin and map building stays on, so GameSlate may build again by itself if a game has no maps. You can turn that off in Settings.';

function Question(props: {
    facts: Extract<BuildQuestionFacts, { kind: 'ask' }>;
    api: Pick<PluginsApi, 'acceptFiles' | 'enableMaps' | 'startJob'>;
    mayChange: boolean;
    onNotNow: () => Promise<void>;
}) {
    const { plugin, game } = props.facts;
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
    return (
        <>
            <h2>Build the maps for {game.title}?</h2>
            <FileLines lines={plugin.files.lines} problem={plugin.files.problem} />
            <p className="connect-line">{BUILD_TIME_WORDS}</p>
            <p className="connect-line">{BUILD_LEAVES}</p>
            {problem && (
                <p className="connect-problem" role="alert">
                    {problem}
                </p>
            )}
            {props.mayChange ? (
                <div className="connect-actions">
                    {!plugin.files.problem && (
                        <button
                            type="button"
                            className="spot-action-btn primary"
                            disabled={busy}
                            onClick={() => run(() => pressBuild(props.api, props.facts))}
                        >
                            Build maps
                        </button>
                    )}
                    <button
                        type="button"
                        className="text-link-btn"
                        disabled={busy}
                        onClick={() => run(props.onNotNow)}
                    >
                        Not now
                    </button>
                </div>
            ) : (
                <p className="connect-line">{ANSWER_ELSEWHERE}</p>
            )}
        </>
    );
}

function NotFound(props: { mayChange: boolean; onNotNow: () => Promise<void> }) {
    const [problem, setProblem] = useState<string | null>(null);
    return (
        <>
            <p className="connect-line">{FILES_NOT_FOUND}</p>
            {problem && (
                <p className="connect-problem" role="alert">
                    {problem}
                </p>
            )}
            {props.mayChange && (
                <div className="connect-actions">
                    <button
                        type="button"
                        className="text-link-btn"
                        onClick={() => {
                            /* the failure is caught and shown above: nothing is left to await at a click */
                            void props
                                .onNotNow()
                                .catch((e: unknown) =>
                                    setProblem(e instanceof Error ? e.message : String(e)),
                                );
                        }}
                    >
                        Not now
                    </button>
                </div>
            )}
        </>
    );
}

/** The question card for `facts`, with its answers. */
export function BuildQuestion(props: {
    facts: BuildQuestionFacts;
    api: Pick<PluginsApi, 'acceptFiles' | 'enableMaps' | 'startJob'>;
    memory: Pick<BuildQuestionMemory, 'set'>;
    mayChange: boolean;
}) {
    const { facts, memory } = props;
    const notNow = () => memory.set(facts.game.id, facts.plugin.id, true);
    const body =
        facts.kind === 'ask' ? (
            <Question facts={facts} api={props.api} mayChange={props.mayChange} onNotNow={notNow} />
        ) : (
            <NotFound mayChange={props.mayChange} onNotNow={notNow} />
        );
    /* a screen that may not answer sees the question in the page, with no buttons and nothing to
     * dismiss, so it is never a pop-up it cannot close (FIRSTRUN-13) */
    if (!props.mayChange)
        return (
            <section className="connect-card build-question" aria-label="Build the maps">
                {body}
            </section>
        );
    /* the scrolling pop-up the share sheet uses, so on a short screen its buttons are reached by
     * scrolling; no click outside answers it, only a button does */
    return (
        <div className="settings-backdrop">
            <section
                className="settings-modal connect-modal build-question"
                role="dialog"
                aria-label="Build the maps"
            >
                {body}
            </section>
        </div>
    );
}

/** The question where the shell shows it: under the bar, on every page, while a game is read. */
export function BuildQuestionSlot(props: {
    m: Pick<AppModel, 'gameId' | 'gameState' | 'pack' | 'live'>;
    mayChange: boolean;
    streaming: boolean;
}) {
    const { m } = props;
    const wanted = props.streaming && m.pack?.buildsAssets === true && m.gameId !== null;
    const api = usePlugins(wanted, false);
    const memory = useBuildQuestionMemory(wanted);
    const facts = questionFor({
        data: wanted ? api.data : null,
        gameId: m.gameId,
        reading: m.gameState !== null,
        consent: m.live.consent,
        declined: memory.declined,
    });
    if (facts === null) return null;
    return <BuildQuestion facts={facts} api={api} memory={memory} mayChange={props.mayChange} />;
}
