import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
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
import type { GamesKept } from '../hooks/useGamesKept.js';
import { GamePage } from './GamePage.js';
import { MayChange } from './PluginFiles.js';
import { PlayingTag } from './PluginRows.js';
import { RowGroup } from './PluginRows.js';
import { SectionNotes } from './SectionNotes.js';
import { SettingsIcon } from './SettingsIcons.js';

/* Settings → Games (SETTINGS-370 to 375, 440 to 445): the systems with their game counts, each
 * opening its games, search, and a page for each game at its own address. */

type Go = (to: GamesTarget) => void;

/** What a row is called to the page, so Back can find the one that was opened (SETTINGS-486). */
const openedOf = (to: NonNullable<GamesTarget>): string =>
    'game' in to ? `game:${to.game}` : `system:${to.system}`;

function GameRow(props: { entry: GameEntry; playing: boolean; showSystem: boolean; onGo: Go }) {
    const { game } = props.entry;
    const system = props.showSystem ? systemLineOf(props.entry) : null;
    return (
        <li>
            <a
                className="settings-row plugin-row"
                href={hashOfGamePlace(game.id)}
                data-open={openedOf({ game: game.id })}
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
                data-open={openedOf({ system: plugin.id })}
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

function GameList(props: {
    entries: readonly GameEntry[];
    playingId: string | null;
    query: string;
    onQuery: (query: string) => void;
    onGo: Go;
}) {
    const { query } = props;
    const typed = query.trim() !== '';
    const shown = filterGames(props.entries, query);
    const playing = shown.find(e => e.game.id === props.playingId);
    const row = (e: GameEntry) => (
        <GameRow
            key={e.game.id}
            entry={e}
            playing={e.game.id === props.playingId}
            showSystem
            onGo={props.onGo}
        />
    );
    /* the game being played is listed apart, once (SETTINGS-372, 492) */
    const others = shown.filter(e => e !== playing);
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
                    onChange={e => props.onQuery(e.target.value)}
                />
            </label>
            {playing && <RowGroup title="Playing now">{row(playing)}</RowGroup>}
            {typed ? (
                others.length > 0 && <ul className="settings-list">{others.map(row)}</ul>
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
                    showSystem={false}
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

/** What the address shows among the games the PC lists: a game's page, a listed system's games, or
 * else the list. */
type GamesView =
    | { kind: 'game'; entry: GameEntry }
    | { kind: 'system'; id: string; entries: GameEntry[] }
    | { kind: 'list' };

function viewOf(entries: readonly GameEntry[], place: GamesPlace): GamesView {
    const entry = place.game === null ? undefined : findGame(entries, place.game);
    if (entry) return { kind: 'game', entry };
    const ofSystem = entries.filter(e => e.plugin.id === place.system);
    if (place.system !== null && ofSystem.length > 0) {
        return { kind: 'system', id: place.system, entries: ofSystem };
    }
    return { kind: 'list' };
}

const keyOf = (view: GamesView): string =>
    view.kind === 'system' ? `system:${view.id}` : view.kind;

/**
 * What Back returns to (SETTINGS-486, 487): a list, or a system's games, left for a game or a
 * system, is shown again scrolled as it was with the row that was opened focused; a page opened
 * from nothing starts at the top. The scrolling element is the Settings page that holds this one.
 */
function useKeptPlace(
    viewKey: string,
    root: RefObject<HTMLElement | null>,
    places: GamesKept['places'],
    /* `away`: the address is off Games, so this render is no return to a list */
    shown: 'away' | 'waiting' | 'drawn',
) {
    const at = useRef<string | null>(null);
    const scroller = useCallback(
        () => root.current?.closest<HTMLElement>('.settings-page') ?? null,
        [root],
    );
    /** Called as a row is tapped, while the list is still on the screen. */
    const remember = useCallback(
        (to: NonNullable<GamesTarget>) => {
            places.set(at.current ?? viewKey, {
                scrollTop: scroller()?.scrollTop ?? 0,
                opened: openedOf(to),
            });
        },
        [scroller, places, viewKey],
    );
    useLayoutEffect(() => {
        /* the rows aren't drawn until the games are listed: the place waits for them */
        /* the address left Games (a game's Permissions) while this page is still up for a render:
         * that is no return to the list, so its place is neither used nor spent */
        if (shown === 'away') {
            at.current = null;
            return;
        }
        if (shown === 'waiting' || at.current === viewKey) return;
        const first = at.current === null;
        at.current = viewKey;
        const el = scroller();
        const back = places.get(viewKey);
        places.delete(viewKey);
        /* a page that mounts on its view, with no place kept, is where it was opened: not moved */
        if (first && back === undefined) return;
        if (el !== null) el.scrollTop = back?.scrollTop ?? 0;
        if (back === undefined) return;
        const row = [...(root.current?.querySelectorAll<HTMLElement>('[data-open]') ?? [])].find(
            r => r.dataset.open === back.opened,
        );
        row?.focus({ preventScroll: true });
    }, [viewKey, root, scroller, places, shown]);
    return remember;
}

export function GamesPage(props: {
    api: PluginsApi;
    /** the game being played, or null */
    playingId: string | null;
    mayChange: boolean | undefined;
    /** where the place is held across a visit to Permissions (SETTINGS-682); its own when none */
    kept?: GamesKept;
}) {
    const { data, error } = props.api;
    const { place, away, go } = useGamePlace();
    const entries = data === null ? null : gamesOf(data.plugins);
    useLeaveGone(entries, place.game, go);
    const root = useRef<HTMLDivElement>(null);
    const own = useRef<GamesKept>({ places: new Map(), query: '' });
    const kept = props.kept ?? own.current;
    const [query, setQueryState] = useState(kept.query);
    const setQuery = useCallback(
        (value: string) => {
            kept.query = value;
            setQueryState(value);
        },
        [kept],
    );
    const view = entries === null ? null : viewOf(entries, place);
    const remember = useKeptPlace(
        view === null ? 'list' : keyOf(view),
        root,
        kept.places,
        away ? 'away' : view === null ? 'waiting' : 'drawn',
    );
    const open = useCallback(
        (to: GamesTarget) => {
            if (to !== null) remember(to);
            go(to);
        },
        [remember, go],
    );
    return (
        <MayChange.Provider value={props.mayChange === true}>
            <div className="settings-section games-page" ref={root}>
                <SectionNotes data={data} error={error} />
                {entries !== null && view !== null && (
                    <GamesBody
                        entries={entries}
                        view={view}
                        query={query}
                        onQuery={setQuery}
                        playingId={props.playingId}
                        api={props.api}
                        onGo={open}
                    />
                )}
            </div>
        </MayChange.Provider>
    );
}

/** What the address asks for, drawn. */
function GamesBody(props: {
    entries: readonly GameEntry[];
    view: GamesView;
    query: string;
    onQuery: (query: string) => void;
    playingId: string | null;
    api: PluginsApi;
    onGo: Go;
}) {
    const { view, playingId } = props;
    switch (view.kind) {
        case 'game':
            return (
                <GamePage
                    entry={view.entry}
                    playing={view.entry.game.id === playingId}
                    job={props.api.data?.job ?? null}
                    api={props.api}
                    foldersError={props.api.data?.foldersError ?? null}
                    home={props.api.data?.home}
                />
            );
        case 'system':
            return <SystemGames entries={view.entries} playingId={playingId} onGo={props.onGo} />;
        case 'list':
            return (
                <GameList
                    entries={props.entries}
                    playingId={playingId}
                    query={props.query}
                    onQuery={props.onQuery}
                    onGo={props.onGo}
                />
            );
    }
}
