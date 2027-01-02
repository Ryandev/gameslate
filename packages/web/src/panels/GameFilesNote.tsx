import { hashOfPermissionGame } from '../settings/permissions-state.js';
import { MABEL_COMMAND } from '../settings/mabel-command.js';
import type { PluginGame } from '../settings/games-list.js';
import { usePcOs } from '../hooks/usePcOs.js';
import { NotFoundNote } from './NotFoundNote.js';

/*
 * What a game's page says when no folder is offered to build its maps from (FILES-19, FILES-32,
 * FILES-33, GAMEDIR-07): which files it looked for and where; that a folder the PC found waits for
 * the player's yes, on the game's permissions page (SETTINGS-594); or nothing, for a game that
 * builds no maps (its headline says so). The PC's `lookedFor`, `found` and `foldersError` are all it
 * reads. A later `notHere` field slots in where `lookedFor` is read.
 */

/* FIRSTRUN-33: a Windows install has no command of Mabel's to offer */
function ExtractCommand({ gameId }: { gameId: string }) {
    if (usePcOs(true)?.pcOs === 'windows') return null;
    return (
        <p className="plugin-job-note">
            {/* a command, in the body font (THEME-06: monospace is for versions and paths), unquoted so it copies whole */}
            Or build them on the PC with: {MABEL_COMMAND} extract-assets {gameId} --input-dir
            &lt;folder&gt;
        </p>
    );
}

export function GameFilesNote(props: { game: PluginGame; foldersError: string | null }) {
    const { game } = props;
    /* the games are not asked about (FILES-19: no folder for any game says why once) */
    if (props.foldersError) return null;
    /* a folder waits for the player's yes, though another may already build (GAMEDIR-50) */
    if (game.found != null) {
        return (
            <p className="plugin-job-note">
                <a className="text-link-btn" href={hashOfPermissionGame(game.id)}>
                    Answer on its permissions page
                </a>
            </p>
        );
    }
    if (game.sources.length > 0 || game.lookedFor === undefined) return null;
    return (
        <>
            {/* why an agreed folder isn't offered, e.g. that it needs its yes again (GAMEDIR-49) */}
            {game.unoffered.map(u => (
                <p key={u.folder} className="plugin-job-note">
                    {u.reason}
                </p>
            ))}
            <NotFoundNote lookedFor={game.lookedFor} />
            <ExtractCommand gameId={game.id} />
        </>
    );
}
