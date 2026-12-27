import type { JobStatus, MapsBuilt, PluginView } from '@gameslate/sdk';
import type { PluginsApi } from '../hooks/usePlugins.js';
import { AskAgain } from './AskAgain.js';

/* Lines of a game's row in Settings → Plugins that carry no logic of the row's own. */

/** Only a `built` or `none` record can say its last run failed; `unknown` has no record to ask. */
export const lastBuildFailed = (maps: MapsBuilt): boolean =>
    maps.state !== 'unknown' && maps.lastBuildFailed === true;

/** What each folder should hold, once per input rather than on every folder row. */
export function InputHints(props: { hints: readonly string[] }) {
    return (
        <>
            {props.hints.map(hint => (
                <p key={hint} className="plugin-job-note plugin-input-hint">
                    {hint}
                </p>
            ))}
        </>
    );
}

/** The game's record of a failed run (SETTINGS-141), and a Not now to the build question that can
 * be taken back (FIRSTRUN-12). */
export function GameNotes(props: {
    game: PluginView['games'][number];
    job: JobStatus | null;
    pluginId: string;
    api: Pick<PluginsApi, 'buildAnswer'>;
}) {
    const { game, job } = props;
    return (
        <>
            {lastBuildFailed(game.maps) && job?.state !== 'failed' && (
                <p className="plugin-job-note is-error">The last build failed.</p>
            )}
            <AskAgain
                gameId={game.id}
                pluginId={props.pluginId}
                declined={game.build?.declined === true}
                api={props.api}
            />
        </>
    );
}
