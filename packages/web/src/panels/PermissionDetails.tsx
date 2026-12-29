import type { PluginView } from '@gameslate/sdk';
import { savingKey, type PermissionsApi } from '../hooks/usePermissions.js';
import type { GamePermissions } from '../settings/permissions-state.js';
import { FileGroups, NOT_FOUND_ALLOWED, type FolderSwitch } from './FileGroups.js';
import { SwitchRow } from './PermissionSwitch.js';
import { fullPath } from './readGroups.js';

/* "Files, to build maps" on a game's permissions page (SETTINGS-852): everything the game's maps are
 * built from, folder by folder, each folder's switch on its own bullet. The PC says what is read,
 * what is there and which switch is on; nothing here works any of it out. Every word from a manifest
 * or a game is shown as text. */

/* the folders other games read too, said by the switch before it is pressed (SETTINGS-393) */
const sharedLine = (titles: readonly string[]): string | undefined =>
    titles.length === 0 ? undefined : `Also used by ${titles.join(', ')}`;

function folderSwitches(game: GamePermissions, usable: boolean, api: PermissionsApi) {
    const { gameId } = game;
    return game.switches.folders.map((f): FolderSwitch => {
        const pressed = { route: 'folder' as const, gameId, folder: f.folder, on: !f.on };
        return {
            folder: f.folder,
            on: f.on,
            usable: f.usable && usable,
            saving: api.isSaving(savingKey(pressed)),
            shared: sharedLine(f.sharedWith.map(o => o.title)),
            onPress: () => api.change(pressed),
        };
    });
}

/* the yes given covers a folder that appears later, until the player takes it back: the game or every
 * folder switched off, or files to be asked about again */
const laterAllowed = (game: GamePermissions, plugin: PluginView | undefined): boolean => {
    const { read, folders } = game.switches;
    const mapsOff = folders.length > 0 && folders.every(f => !f.on);
    return plugin?.files.accepted === true && !game.filesAgain && read.on && !mapsOff;
};

export function FilesSection(props: {
    game: GamePermissions;
    /** this screen may change permissions now */
    usable: boolean;
    api: PermissionsApi;
    /** the game's plugin, once the PC has sent the list of plugins */
    plugin: PluginView | undefined;
    home: string | undefined;
}) {
    const { game, plugin, home } = props;
    const offered = plugin?.games.find(g => g.id === game.gameId);
    const places = offered?.places ?? [];
    const switches = folderSwitches(game, props.usable, props.api);
    /* a switch with no bullet to sit on (the list of plugins isn't here yet) is a row of its own, by
     * the folder as shown and never its `@` code where the PC gave a name (SETTINGS-598) */
    const alone = switches.filter(s => !places.some(p => p.folder === s.folder));
    const nameOf = (folder: string) =>
        fullPath(offered?.sources.find(s => s.folder === folder)?.shown ?? folder, home);
    const problem = plugin?.files.problem ?? null;
    const unoffered = offered?.unoffered ?? [];
    if (places.length + alone.length + unoffered.length === 0 && problem === null) return null;
    return (
        <section className="settings-group files-section">
            <h3 className="settings-group-title">Files, to build maps</h3>
            {/* FILES-07: the record of what was allowed can't be read */}
            {problem !== null && (
                <p className="plugin-job-note is-error" role="alert">
                    {problem}
                </p>
            )}
            <FileGroups places={places} home={home} switches={switches} />
            {places.some(p => p.here === false) && laterAllowed(game, plugin) && (
                <p className="plugin-job-note">{NOT_FOUND_ALLOWED}</p>
            )}
            {alone.length > 0 && (
                <div className="settings-section">
                    {alone.map(s => (
                        <SwitchRow
                            key={s.folder}
                            label={nameOf(s.folder)}
                            on={s.on}
                            usable={s.usable}
                            saving={s.saving}
                            onPress={s.onPress}
                            {...(s.shared === undefined ? {} : { line: s.shared })}
                        />
                    ))}
                </div>
            )}
            {unoffered.map(u => (
                /* SETTINGS-43: found, but it leads outside the game folders */
                <p key={u.folder} className="plugin-job-note is-error">
                    Not offered: {u.reason}
                </p>
            ))}
        </section>
    );
}
