import { useState } from 'react';
import type { PermissionsApi } from '../hooks/usePermissions.js';
import {
    hashOfPermissionGame,
    STATUS_WORD,
    type GamePermissions,
} from '../settings/permissions-state.js';
import { SettingsButton } from './SettingsButton.js';
import { SettingsIcon } from './SettingsIcons.js';
import { SettingsPopup } from './SettingsPopup.js';

/* Settings → Permissions (SETTINGS-390 to 398): every game's state, and one game's switches with
 * Remove permissions. Everything shown is the PC's: no status or switch is worked out here. */

/** The word a game's state is shown as: a mark and a word, never a colour alone. Only "Asks
 * first" is waiting on the player, so only it is amber (docs/game-skins.md). */
function StateWord({ status }: { status: GamePermissions['status'] }) {
    return (
        <span className={`settings-state${status === 'asks-first' ? ' is-waiting' : ''}`}>
            <span aria-hidden="true">● </span>
            {STATUS_WORD[status]}
        </span>
    );
}

function GameRow(props: { game: GamePermissions; onGo: (gameId: string) => void }) {
    const { game } = props;
    return (
        <li>
            <a
                className="settings-row plugin-row"
                href={hashOfPermissionGame(game.gameId)}
                onClick={e => {
                    e.preventDefault();
                    props.onGo(game.gameId);
                }}
            >
                <span className="plugin-row-text">
                    <span className="settings-row-title">{game.title}</span>
                    <span className="plugin-row-line">{game.plugin.name}</span>
                </span>
                <StateWord status={game.status} />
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
    onPress: () => void;
}) {
    return (
        <li>
            <button
                type="button"
                role="switch"
                aria-checked={props.on}
                className="settings-row permission-switch"
                disabled={!props.usable}
                onClick={props.onPress}
            >
                <span className="plugin-row-text">
                    <span className="settings-row-title">{props.label}</span>
                    {props.line !== undefined && (
                        <span className="plugin-row-line">{props.line}</span>
                    )}
                </span>
                <span className="opt-word">
                    <span aria-hidden="true">{props.on ? '● ' : '○ '}</span>
                    {props.on ? 'On' : 'Off'}
                </span>
            </button>
        </li>
    );
}

/* the folders other games read too, said on the switch before it is pressed (SETTINGS-393) */
const sharedLine = (titles: readonly string[]): string | undefined =>
    titles.length === 0 ? undefined : `Also used by ${titles.join(', ')}`;

function GameSwitches(props: { game: GamePermissions; usable: boolean; api: PermissionsApi }) {
    const { game, api } = props;
    const { gameId } = game;
    const { read, live, folders } = game.switches;
    const usable = (s: { usable: boolean }) => s.usable && props.usable;
    return (
        <>
            <ul className="settings-list">
                <SwitchRow
                    label="Let GameSlate read this game"
                    on={read.on}
                    usable={usable(read)}
                    onPress={() => api.change({ route: 'read', gameId, on: !read.on })}
                />
            </ul>
            <section className="settings-group">
                <h3 className="settings-group-title">While you play</h3>
                <ul className="settings-list">
                    <SwitchRow
                        label="Follow the game live"
                        line="Where you are, your items and progress"
                        on={live.on}
                        usable={usable(live)}
                        onPress={() => api.change({ route: 'live', gameId, on: !live.on })}
                    />
                </ul>
            </section>
            {folders.length > 0 && (
                <section className="settings-group">
                    <h3 className="settings-group-title">Files, to build maps</h3>
                    <ul className="settings-list">
                        {folders.map(f => (
                            <SwitchRow
                                key={f.folder}
                                label={f.folder}
                                line={sharedLine(f.sharedWith.map(o => o.title))}
                                on={f.on}
                                usable={usable(f)}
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
                    </ul>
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
            <SettingsButton kind="danger" onClick={() => setAsking(true)}>
                Remove permissions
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

function GamePage(props: { game: GamePermissions; api: PermissionsApi; mayChange: boolean }) {
    const { game, api, mayChange } = props;
    const problem = api.data?.problem ?? null;
    /* looking only, or a file the PC can't use: shown as they are, not changeable */
    const usable = mayChange && problem === null;
    return (
        <div className="plugin-page">
            <h3 className="plugin-page-title">{game.title}</h3>
            <p className="plugin-page-state">
                {game.plugin.name} · <StateWord status={game.status} />
            </p>
            <GameSwitches game={game} usable={usable} api={api} />
            {usable && <RemoveButton game={game} api={api} />}
        </div>
    );
}

/** The page: the list of games, or one game's page when `gameId` names a game the PC lists. */
export function PermissionsPage(props: {
    api: PermissionsApi;
    gameId: string | null;
    mayChange: boolean | undefined;
    onGo: (gameId: string | null) => void;
}) {
    const { api, gameId } = props;
    const games = api.data?.games;
    const game = games?.find(g => g.gameId === gameId);
    return (
        <div className="plugins-page">
            {api.data !== null && api.data.problem !== null && (
                <p role="alert">{api.data.problem}</p>
            )}
            {api.error !== null && <p role="alert">{api.error}</p>}
            {game ? (
                <GamePage game={game} api={api} mayChange={props.mayChange === true} />
            ) : (
                <section className="settings-group">
                    <ul className="settings-list">
                        {(games ?? []).map(g => (
                            <GameRow key={g.gameId} game={g} onGo={props.onGo} />
                        ))}
                    </ul>
                </section>
            )}
        </div>
    );
}
