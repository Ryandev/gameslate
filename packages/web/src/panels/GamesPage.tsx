import { useEffect, useRef, useState } from 'react';
import type { PluginsApi } from '../hooks/usePlugins.js';
import { useGamePlace } from '../hooks/useGamePlace.js';
import { hashOfGamePlace } from '../settings/game-hash.js';
import {
    filterGames,
    findGame,
    gamesOf,
    groupGames,
    type GameEntry,
} from '../settings/games-list.js';
import { GamePage } from './GamePage.js';
import { MayChange } from './PluginFiles.js';
import { PlayingTag } from './PluginRows.js';
import { RowGroup } from './PluginRows.js';
import { SectionNotes } from './SectionNotes.js';
import { SettingsIcon } from './SettingsIcons.js';

/* Settings → Games (SETTINGS-370 to 375): every game the PC lists, grouped under its plugin, with
 * search, and a page for each game at its own address. */

function GameRow(props: { entry: GameEntry; playing: boolean; onGo: (id: string) => void }) {
    const { game, plugin } = props.entry;
    return (
        <li>
            <a
                className="settings-row plugin-row"
                href={hashOfGamePlace(game.id)}
                onClick={e => {
                    e.preventDefault();
                    props.onGo(game.id);
                }}
            >
                <span className="plugin-row-text">
                    <span className="settings-row-title">{game.title}</span>
                    <span className="plugin-row-line">{plugin.name}</span>
                </span>
                {props.playing && <PlayingTag />}
                <span className="settings-chevron">
                    <SettingsIcon name="chevron" size={16} />
                </span>
            </a>
        </li>
    );
}

function GameList(props: {
    entries: readonly GameEntry[];
    playingId: string | null;
    onGo: (id: string) => void;
}) {
    const [query, setQuery] = useState('');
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
                    placeholder="Name or plugin"
                    onChange={e => setQuery(e.target.value)}
                />
            </label>
            {playing && <RowGroup title="Playing now">{row(playing)}</RowGroup>}
            {groupGames(shown).map(g => (
                <RowGroup key={g.plugin.id} title={g.plugin.name}>
                    {g.games.map(row)}
                </RowGroup>
            ))}
            {shown.length === 0 && <p className="plugin-job-note">No game matches.</p>}
        </>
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
    useLeaveGone(entries, place, go);
    const open = place !== null && entries !== null ? findGame(entries, place) : undefined;
    return (
        <MayChange.Provider value={props.mayChange === true}>
            <div className="settings-section games-page">
                <SectionNotes data={data} error={error} />
                {entries !== null && open && (
                    <GamePage
                        entry={open}
                        playing={open.game.id === props.playingId}
                        job={data?.job ?? null}
                        api={props.api}
                    />
                )}
                {entries !== null && !open && (
                    <GameList entries={entries} playingId={props.playingId} onGo={go} />
                )}
            </div>
        </MayChange.Provider>
    );
}
