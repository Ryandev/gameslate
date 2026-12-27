import { useContext, useState } from 'react';
import { useBuildQuestionMemory } from '../hooks/useBuildQuestion.js';
import { MayChange } from './PluginFiles.js';

/** A game's "Not now" to the build question, and the way to be asked again (FIRSTRUN-12): the
 * other way to forget it, besides pressing Build maps on the empty Map. Nothing while the game
 * was not said not now to, or on a screen that may not change plugins. */
export function AskAgain(props: { gameId: string; pluginId: string }) {
    const mayChange = useContext(MayChange);
    const memory = useBuildQuestionMemory(true);
    const [problem, setProblem] = useState<string | null>(null);
    const said = memory.declined?.some(
        d => d.gameId === props.gameId && d.pluginId === props.pluginId,
    );
    if (!said || !mayChange) return null;
    return (
        <>
            <p className="plugin-job-note">
                You chose Not now when GameSlate asked to build this game&apos;s maps.{' '}
                <button
                    type="button"
                    className="text-link-btn"
                    onClick={() => {
                        /* the failure is caught and shown below: nothing is left to await at a click */
                        void memory
                            .set(props.gameId, props.pluginId, false)
                            .catch((e: unknown) =>
                                setProblem(e instanceof Error ? e.message : String(e)),
                            );
                    }}
                >
                    Ask again
                </button>
            </p>
            {problem && (
                <p className="plugin-job-note is-error" role="alert">
                    {problem}
                </p>
            )}
        </>
    );
}
