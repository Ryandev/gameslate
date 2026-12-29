import { useState } from 'react';
import { savingKey, type PermissionsApi } from '../hooks/usePermissions.js';
import {
    hashOfPermissionGame,
    STATUS_WORD,
    type GamePermissions,
} from '../settings/permissions-state.js';
import { usePcOs } from '../hooks/usePcOs.js';
import { hashOfGamePlace } from '../settings/game-hash.js';
import { FilesAsk } from './PluginFiles.js';
import { UNPAIRED_NOTE } from './PairingSection.js';
import type { PluginsApi } from '../hooks/usePlugins.js';
import type { FileGrant, FileLine, PluginsResponse } from '@gameslate/sdk';
import { ExactDetails } from './PermissionDetails.js';
import { AskAgain } from './AskAgain.js';
import { FoundFolder } from './PluginBuilds.js';
import { MayChange } from './PluginFiles.js';
import { NeverRead } from './PluginReading.js';
import { FoldersError } from './FoldersError.js';
import { SettingsButton } from './SettingsButton.js';
import { SettingsIcon } from './SettingsIcons.js';
import { SettingsPopup } from './SettingsPopup.js';
import { OptionToggle } from './PanelChrome.js';

/* Settings → Permissions (SETTINGS-390 to 398): every game's state, and one game's switches with
 * Remove permissions. Everything shown is the PC's: no status or switch is worked out here. */

/** The word a game's state is shown as: a mark and a word, never a colour alone. Amber means only
 * "waiting on you" (docs/game-skins.md): a game asking first is amber only while a question is
 * waiting for the player (SETTINGS-583), not for every game not yet allowed. */
function StateWord({ game }: { game: GamePermissions }) {
    const { status } = game;
    return (
        <span
            className={`settings-state${status === 'asks-first' && game.filesAgain ? ' is-waiting' : ''}`}
        >
            <span aria-hidden="true">● </span>
            {STATUS_WORD[status]}
        </span>
    );
}

/* a game and its plugin that share a name say it once (SETTINGS-464) */
const pluginNameOf = (game: GamePermissions): string | null =>
    game.plugin.name === game.title ? null : game.plugin.name;

/* what is not Allowed (blocked, new, partly) comes first, each group in the PC's order
 * (SETTINGS-463) */
const needsFirst = (games: readonly GamePermissions[]): GamePermissions[] => [
    ...games.filter(g => g.status !== 'allowed'),
    ...games.filter(g => g.status === 'allowed'),
];

function GameRow(props: { game: GamePermissions; onGo: (gameId: string) => void }) {
    const { game } = props;
    return (
        <li>
            <a
                className="settings-row plugin-row"
                data-game={game.gameId}
                href={hashOfPermissionGame(game.gameId)}
                onClick={e => {
                    e.preventDefault();
                    props.onGo(game.gameId);
                }}
            >
                <span className="plugin-row-text">
                    <span className="settings-row-title">{game.title}</span>
                    {pluginNameOf(game) !== null && (
                        <span className="plugin-row-line">{game.plugin.name}</span>
                    )}
                </span>
                <StateWord game={game} />
                <span className="settings-chevron">
                    <SettingsIcon name="chevron" size={16} />
                </span>
            </a>
        </li>
    );
}

/** One switch: its name, a line under it, and its state as a mark and a word. */
function SwitchRow(props: {
    label: string;
    line?: string;
    on: boolean;
    usable: boolean;
    /** the PC is saving this switch's answer (SETTINGS-645) */
    saving: boolean;
    onPress: () => void;
}) {
    /* the row "Keep the screen awake" is, so the two look alike wherever that row changes
     * (SETTINGS-462); while it is saved its line says so and it waits for the PC */
    const line = props.saving ? 'Saving…' : props.line;
    return (
        <OptionToggle
            label={props.label}
            checked={props.on}
            disabled={!props.usable || props.saving}
            onToggle={props.onPress}
            {...(line === undefined ? {} : { line })}
        />
    );
}

/* the folders other games read too, said on the switch before it is pressed (SETTINGS-393) */
const sharedLine = (titles: readonly string[]): string | undefined =>
    titles.length === 0 ? undefined : `Also used by ${titles.join(', ')}`;

function GameSwitches(props: {
    game: GamePermissions;
    usable: boolean;
    api: PermissionsApi;
    /** the folders this game's maps are built from, as the PC names them to a screen */
    sources: readonly { folder: string; shown?: string | undefined }[];
    /** the PC reads nothing of this plugin's games on Windows yet (FIRSTRUN-32) */
    notOnWindows: boolean;
}) {
    const { game, api } = props;
    /* an agreed folder's own name is an `@` code that carries no path: the switch says it as shown (SETTINGS-598) */
    const nameOf = (folder: string) =>
        props.sources.find(s => s.folder === folder)?.shown ?? folder;
    const { gameId } = game;
    const { read, live, folders } = game.switches;
    const usable = (s: { usable: boolean }) => s.usable && props.usable;
    return (
        <>
            <div className="settings-section">
                <SwitchRow
                    label="Let GameSlate read this game"
                    on={read.on}
                    usable={usable(read)}
                    saving={api.isSaving(savingKey({ route: 'read', gameId, on: !read.on }))}
                    onPress={() => api.change({ route: 'read', gameId, on: !read.on })}
                />
            </div>
            <section className="settings-group">
                <h3 className="settings-group-title">While you play</h3>
                <div className="settings-section">
                    {props.notOnWindows ? (
                        <p className="plugin-job-note">Not read on Windows yet.</p>
                    ) : (
                        <SwitchRow
                            label="Follow the game live"
                            line={
                                game.status === 'blocked'
                                    ? 'Nothing is followed while this game is blocked'
                                    : 'Where you are, your items and progress'
                            }
                            on={live.on}
                            usable={usable(live)}
                            saving={api.isSaving(
                                savingKey({ route: 'live', gameId, on: !live.on }),
                            )}
                            onPress={() => api.change({ route: 'live', gameId, on: !live.on })}
                        />
                    )}
                </div>
            </section>
            {folders.length > 0 && (
                <section className="settings-group">
                    <h3 className="settings-group-title">Files, to build maps</h3>
                    <div className="settings-section">
                        {folders.map(f => (
                            <SwitchRow
                                key={f.folder}
                                label={nameOf(f.folder)}
                                line={sharedLine(f.sharedWith.map(o => o.title))}
                                on={f.on}
                                usable={usable(f)}
                                saving={api.isSaving(
                                    savingKey({
                                        route: 'folder',
                                        gameId,
                                        folder: f.folder,
                                        on: !f.on,
                                    }),
                                )}
                                onPress={() =>
                                    api.change({
                                        route: 'folder',
                                        gameId,
                                        folder: f.folder,
                                        on: !f.on,
                                    })
                                }
                            />
                        ))}
                    </div>
                </section>
            )}
        </>
    );
}

function RemoveButton(props: { game: GamePermissions; api: PermissionsApi }) {
    const [asking, setAsking] = useState(false);
    const { game } = props;
    return (
        <>
            {/* the PC is saving the Remove: it says so and waits (SETTINGS-649) */}
            <SettingsButton
                kind="danger"
                disabled={props.api.isSaving(savingKey({ route: 'remove', gameId: game.gameId }))}
                onClick={() => setAsking(true)}
            >
                {props.api.isSaving(savingKey({ route: 'remove', gameId: game.gameId }))
                    ? 'Saving…'
                    : 'Remove permissions'}
            </SettingsButton>
            <p className="plugin-row-line">
                GameSlate stops reading this game, and asks you next time.
            </p>
            {asking && (
                <SettingsPopup
                    title={`Remove permissions for ${game.title}?`}
                    goes="This game's answers, its block, its live switch and the files it agreed."
                    stays="Folder blocks, this game's maps, your notes, pins and progress."
                    confirm="Remove permissions"
                    kind="danger"
                    onConfirm={() => {
                        setAsking(false);
                        props.api.change({ route: 'remove', gameId: game.gameId });
                    }}
                    onCancel={() => setAsking(false)}
                />
            )}
        </>
    );
}

/** The player's answer to the folder the PC found a game running from: the game, the offer and
 * yes or no (GAMEDIR-08); throws the PC's reason. */
export type FolderAnswer = (gameId: string, offerId: string, use: boolean) => Promise<void>;

/** What the question about a plugin's files shows, and how its yes is sent (SETTINGS-415). */
export interface FilesAgain {
    lines: readonly FileLine[];
    grants: readonly FileGrant[];
    problem: string | null;
    /** sends the yes for the game, then the PC's list is read again; throws the PC's reason */
    agree: (grants: readonly FileGrant[], gameId: string) => Promise<void>;
}

/* Remove left this game to agree to its plugin's files again: no map is built until it does, and
 * this is where the player is asked (SETTINGS-276, 415) */
function FilesAgainAsk(props: { game: GamePermissions; files: FilesAgain }) {
    const [away, setAway] = useState(false);
    const { game, files } = props;
    if (away) return null;
    return (
        <section className="settings-group">
            <h3 className="settings-group-title">Files, to build maps</h3>
            <p className="plugin-row-line">
                Agree to the files {game.plugin.name} reads for {game.title} again, to build its
                maps.
            </p>
            <FilesAsk
                lines={files.lines}
                grants={files.grants}
                problem={files.problem}
                allowLabel="Agree to these files"
                onAllow={grants => files.agree(grants, game.gameId)}
                onCancel={() => setAway(true)}
            />
        </section>
    );
}

function GamePage(props: {
    game: GamePermissions;
    api: PermissionsApi;
    mayChange: boolean;
    files: FilesAgain | null;
    plugins: PluginsResponse | null;
    answerFolder: FolderAnswer | null;
    buildApi: Pick<PluginsApi, 'buildAnswer'> | null;
}) {
    const { game, api, mayChange } = props;
    const plugin = props.plugins?.plugins.find(p => p.id === game.plugin.id);
    const offered = plugin?.games.find(g => g.id === game.gameId);
    const answer = props.answerFolder;
    /* the PC says per plugin whether it reads on Windows; the page never decides it from an id (FIRSTRUN-32) */
    const notOnWindows = usePcOs(true)?.pcOs === 'windows' && plugin?.readsOnWindows === false;
    const problem = api.data?.problem ?? null;
    /* the yes to a found folder: where its maps are built is the game's page (GAMEDIR-07) */
    const [usedFolder, setUsedFolder] = useState(false);
    /* looking only, a file the PC can't use, or a list not read again: shown, not changeable */
    const usable = mayChange && problem === null && !api.stale;
    return (
        <div className="plugin-page">
            <h2 className="settings-page-title">{game.title}</h2>
            <p className="plugin-page-state">
                {pluginNameOf(game) !== null && <>{game.plugin.name} · </>}
                <StateWord game={game} />
            </p>
            <GameSwitches
                game={game}
                usable={usable}
                api={api}
                sources={offered?.sources ?? []}
                notOnWindows={notOnWindows}
            />
            <FoldersError message={props.plugins?.foldersError ?? null} />
            {usable && game.filesAgain && props.files && (
                <FilesAgainAsk game={game} files={props.files} />
            )}
            {usable && plugin && offered?.found && answer && (
                /* GAMEDIR-07, 08 (SETTINGS-594): the PC's found folder, asked where permissions change */
                <section className="settings-group">
                    <h3 className="settings-group-title">Folder found</h3>
                    <FoundFolder
                        game={offered}
                        found={offered.found}
                        answer={(id, use) =>
                            answer(game.gameId, id, use).then(() => {
                                if (use) setUsedFolder(true);
                            })
                        }
                    />
                </section>
            )}
            {usedFolder && (
                <p className="plugin-job-note">
                    <a className="text-link-btn" href={hashOfGamePlace(game.gameId)}>
                        Build its maps on {game.title}&apos;s page
                    </a>
                </p>
            )}
            {offered?.build?.declined === true && props.buildApi && (
                /* FIRSTRUN-12 (SETTINGS-595): a Not now, taken back where permissions are changed */
                <MayChange.Provider value={usable}>
                    <AskAgain
                        gameId={game.gameId}
                        pluginId={game.plugin.id}
                        declined
                        api={props.buildApi}
                    />
                </MayChange.Provider>
            )}
            {usable && <RemoveButton game={game} api={api} />}
            <ExactDetails game={game} plugins={props.plugins} />
        </div>
    );
}

/** The page: the list of games, or one game's page when `gameId` names a game the PC lists. */
export function PermissionsPage(props: {
    api: PermissionsApi;
    gameId: string | null;
    mayChange: boolean | undefined;
    /** the plugin's files, for a game that must agree to them again: none until the PC says */
    filesOf?: (pluginId: string) => FilesAgain | null;
    /** what `GET /api/plugins` sent, for the game's Exact details (SETTINGS-592) */
    plugins?: PluginsResponse | null;
    answerFolder?: FolderAnswer;
    buildApi?: Pick<PluginsApi, 'buildAnswer'>;
    onGo: (gameId: string | null) => void;
}) {
    const { api, gameId } = props;
    const games = api.data?.games;
    const game = games?.find(g => g.gameId === gameId);
    /* a screen that may not change anything is not sent the list (it is paired-only): it is told
     * how to add the device instead (SETTINGS-397) */
    if (props.mayChange === false)
        return (
            <>
                <p className="plugin-row-line">{UNPAIRED_NOTE}</p>
                {/* the core's fixed words, nothing of this PC (SETTINGS-106, 592) */}
                <NeverRead />
            </>
        );
    if (api.data === null && api.error === null)
        return <p className="plugin-row-line">Reading what GameSlate may do…</p>;
    return (
        <div className="plugins-page">
            {api.data !== null && api.data.problem !== null && (
                <p role="alert">{api.data.problem}</p>
            )}
            {api.error !== null && <p role="alert">{api.error}</p>}
            {game ? (
                <GamePage
                    game={game}
                    api={api}
                    mayChange={props.mayChange === true}
                    files={props.filesOf?.(game.plugin.id) ?? null}
                    plugins={props.plugins ?? null}
                    answerFolder={props.answerFolder ?? null}
                    buildApi={props.buildApi ?? null}
                />
            ) : (
                <section className="settings-group">
                    <ul className="settings-list">
                        {needsFirst(games ?? []).map(g => (
                            <GameRow key={g.gameId} game={g} onGo={props.onGo} />
                        ))}
                    </ul>
                </section>
            )}
        </div>
    );
}
