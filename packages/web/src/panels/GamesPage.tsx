import { useEffect, useRef, useState } from 'react';
import type { PluginsApi } from '../hooks/usePlugins.js';
import { useGamePlace, type GamesPlace, type GamesTarget } from '../hooks/useGamePlace.js';
import { hashOfGamePlace, hashOfSystemPlace } from '../settings/game-hash.js';
import {
    filterGames,
    findGame,
    gamesOf,
    systemLineOf,
    systemsOf,
    type GameEntry,
    type GameSystem,
} from '../settings/games-list.js';
import { GamePage } from './GamePage.js';
import { MayChange } from './PluginFiles.js';
import { PlayingTag } from './PluginRows.js';
import { RowGroup } from './PluginRows.js';
import { SectionNotes } from './SectionNotes.js';
import { SettingsIcon } from './SettingsIcons.js';

/* Settings → Games (SETTINGS-370 to 375, 440 to 445): the systems with their game counts, each
 * opening its games, search, and a page for each game at its own address. */

type Go = (to: GamesTarget) => void;

function GameRow(props: { entry: GameEntry; playing: boolean; onGo: Go }) {
    const { game } = props.entry;
    const system = systemLineOf(props.entry);
    return (
        <li>
            <a
                className="settings-row plugin-row"
                href={hashOfGamePlace(game.id)}
                onClick={e => {
                    e.preventDefault();
                    props.onGo({ game: game.id });
                }}
            >
                <span className="plugin-row-text">
                    <span className="settings-row-title">{game.title}</span>
                    {system !== null && <span className="plugin-row-line">{system}</span>}
                </span>
                {props.playing && <PlayingTag />}
                <span className="settings-chevron">
                    <SettingsIcon name="chevron" size={16} />
                </span>
            </a>
        </li>
    );
}

function SystemRow(props: { system: GameSystem; onGo: Go }) {
    const { plugin, count } = props.system;
    return (
        <li>
            <a
                className="settings-row plugin-row"
                href={hashOfSystemPlace(plugin.id)}
                onClick={e => {
                    e.preventDefault();
                    props.onGo({ system: plugin.id });
                }}
            >
                <span className="plugin-row-text">
                    <span className="settings-row-title">{plugin.name}</span>
                </span>
                <span className="settings-state">{count}</span>
                <span className="settings-chevron">
                    <SettingsIcon name="chevron" size={16} />
                </span>
            </a>
        </li>
    );
}

function GameList(props: { entries: readonly GameEntry[]; playingId: string | null; onGo: Go }) {
    const [query, setQuery] = useState('');
    const typed = query.trim() !== '';
    const shown = filterGames(props.entries, query);
    const playing = shown.find(e => e.game.id === props.playingId);
    const row = (e: GameEntry) => (
        <GameRow
            key={e.game.id}
            entry={e}
            playing={e.game.id === props.playingId}
            onGo={props.onGo}
        />
    );
    return (
        <>
            <p className="plugin-row-line">
                {props.entries.length === 1
                    ? '1 game GameSlate can follow.'
                    : `${props.entries.length} games GameSlate can follow.`}
            </p>
            <label className="game-find">
                <span className="settings-group-title">Find a game</span>
                <input
                    type="search"
                    value={query}
                    placeholder="Name or console"
                    onChange={e => setQuery(e.target.value)}
                />
            </label>
            {playing && <RowGroup title="Playing now">{row(playing)}</RowGroup>}
            {typed ? (
                shown.length > 0 && <ul className="settings-list">{shown.map(row)}</ul>
            ) : (
                <RowGroup title="Systems">
                    {systemsOf(props.entries).map(s => (
                        <SystemRow key={s.plugin.id} system={s} onGo={props.onGo} />
                    ))}
                </RowGroup>
            )}
            {typed && shown.length === 0 && <p className="plugin-job-note">No game matches.</p>}
        </>
    );
}

/** One system's games, as rows (SETTINGS-441); its name is the page's heading. */
function SystemGames(props: { entries: readonly GameEntry[]; playingId: string | null; onGo: Go }) {
    return (
        <ul className="settings-list">
            {props.entries.map(e => (
                <GameRow
                    key={e.game.id}
                    entry={e}
                    playing={e.game.id === props.playingId}
                    onGo={props.onGo}
                />
            ))}
        </ul>
    );
}

/** A game page open while the PC stops listing its game goes back to the list, in place of that
 * address (SETTINGS-379). A game never listed isn't this: that address shows the list. */
function useLeaveGone(
    entries: readonly GameEntry[] | null,
    place: string | null,
    go: (to: null, how: 'replace') => void,
) {
    const listed = useRef(new Set<string>());
    useEffect(() => {
        if (entries === null) return;
        for (const e of entries) listed.current.add(e.game.id);
        if (place && listed.current.has(place) && findGame(entries, place) === undefined) {
            go(null, 'replace');
        }
    }, [entries, place, go]);
}

export function GamesPage(props: {
    api: PluginsApi;
    /** the game being played, or null */
    playingId: string | null;
    mayChange: boolean | undefined;
}) {
    const { data, error } = props.api;
    const { place, go } = useGamePlace();
    const entries = data === null ? null : gamesOf(data.plugins);
    useLeaveGone(entries, place.game, go);
    return (
        <MayChange.Provider value={props.mayChange === true}>
            <div className="settings-section games-page">
                <SectionNotes data={data} error={error} />
                {entries !== null && (
                    <GamesBody
                        entries={entries}
                        place={place}
                        playingId={props.playingId}
                        api={props.api}
                        onGo={go}
                    />
                )}
            </div>
        </MayChange.Provider>
    );
}

/** What the address asks for: a game's page, a listed system's games, or else the list. */
function GamesBody(props: {
    entries: readonly GameEntry[];
    place: GamesPlace;
    playingId: string | null;
    api: PluginsApi;
    onGo: Go;
}) {
    const { entries, place, playingId } = props;
    const open = place.game === null ? undefined : findGame(entries, place.game);
    if (open) {
        return (
            <GamePage
                entry={open}
                playing={open.game.id === playingId}
                job={props.api.data?.job ?? null}
                api={props.api}
            />
        );
    }
    const ofSystem = entries.filter(e => e.plugin.id === place.system);
    if (ofSystem.length > 0) {
        return <SystemGames entries={ofSystem} playingId={playingId} onGo={props.onGo} />;
    }
    return <GameList entries={entries} playingId={playingId} onGo={props.onGo} />;
}
