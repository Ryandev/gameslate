import { useContext, useState } from 'react';
import type { PluginsApi } from '../hooks/usePlugins.js';
import { MayChange } from './PluginFiles.js';

/** A game's "Not now" to the build question, and the way to be asked again (FIRSTRUN-12): the
 * other way to forget it, besides pressing Build maps on the empty Map. Nothing while the game
 * was not said not now to (the PC says so in `GET /api/plugins`), or on a screen that may not
 * change plugins. */
export function AskAgain(props: {
    gameId: string;
    pluginId: string;
    declined: boolean;
    api: Pick<PluginsApi, 'buildAnswer'>;
}) {
    const mayChange = useContext(MayChange);
    const [problem, setProblem] = useState<string | null>(null);
    if (!props.declined || !mayChange) return null;
    return (
        <>
            <p className="plugin-job-note">
                You chose Not now when GameSlate asked to build this game&apos;s maps.{' '}
                <button
                    type="button"
                    className="text-link-btn"
                    onClick={() => {
                        /* the failure is caught and shown below: nothing is left to await at a click */
                        props.api.buildAnswer(props.gameId, props.pluginId, false).then(
                            () => setProblem(null),
                            (e: unknown) => setProblem(e instanceof Error ? e.message : String(e)),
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
