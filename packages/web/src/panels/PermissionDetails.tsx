import type { PluginsResponse } from '@gameslate/sdk';
import type { GamePermissions } from '../settings/permissions-state.js';
import { FileLines } from './PluginFiles.js';
import { NeverRead, ReadingNow } from './PluginReading.js';

/* A game's "Exact details" on its permissions page (SETTINGS-592): what the plugin's page and the
 * Plugins list used to hold, read-only. Nothing here changes anything: the switches above it do.
 * Every word from a manifest or a game is shown as text. The data is what `GET /api/plugins` sent
 * this screen already, so it asks for nothing more, and it is only drawn for a screen that may
 * change things (the page itself is not shown to another). */

/** The folders this game's maps are built from, and why a found one isn't offered. */
function Folders({ game }: { game: PluginsResponse['plugins'][number]['games'][number] }) {
    if (game.sources.length === 0 && game.unoffered.length === 0) return null;
    return (
        <div className="plugin-reading">
            <div className="sec-kicker">
                <span>Folders</span>
            </div>
            {game.sources.map(s => (
                <p key={s.folder} className="plugin-job-note">
                    <span className="plugin-files-folder">{s.shown ?? s.folder}</span>
                    {s.blocked && ': Blocked'}
                </p>
            ))}
            {game.unoffered.map(u => (
                /* SETTINGS-43: found, but it leads outside the game folders */
                <p key={u.folder} className="plugin-job-note is-error">
                    Not offered: {u.reason}
                </p>
            ))}
        </div>
    );
}

/** Reading now, this game's files and folders, and Never read, for the game on the page. */
export function ExactDetails(props: { game: GamePermissions; plugins: PluginsResponse | null }) {
    const { plugins } = props;
    const plugin = plugins?.plugins.find(p => p.id === props.game.plugin.id);
    const game = plugin?.games.find(g => g.id === props.game.gameId);
    return (
        <section className="settings-group exact-details" aria-labelledby="exact-details-title">
            <h3 className="settings-group-title" id="exact-details-title">
                Exact details
            </h3>
            {plugins && <ReadingNow reading={plugins.reading} />}
            {plugin && (plugin.files.lines.length > 0 || plugin.files.problem !== null) && (
                <div className="plugin-reading">
                    <div className="sec-kicker">
                        {/* the files are the plugin's: a plugin of several games reads them for all */}
                        <span>
                            Files {plugin.name} reads
                            {plugin.games.length > 1 ? ', for all its games' : ''}
                        </span>
                    </div>
                    <FileLines lines={plugin.files.lines} problem={plugin.files.problem} />
                </div>
            )}
            {game && <Folders game={game} />}
            <NeverRead />
        </section>
    );
}
