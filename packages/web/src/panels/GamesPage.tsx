import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { JobStatus, PluginView } from '@gameslate/sdk';
import type { PluginsApi } from '../hooks/usePlugins.js';
import {
    findGame,
    gamesCountLine,
    gamesOf,
    groupGames,
    searchGames,
    type GameEntry,
} from '../settings/games-list.js';
import { hashOfGame } from '../settings/settings-route.js';
import { GamePage } from './GamePage.js';
import { SettingsIcon } from './SettingsIcons.js';

/* Settings → Games: the games the PC lists under their systems, with a search, and one game's page
 * under it (SETTINGS-220 to 226). */

export interface GamesPageProps {
    plugins: readonly PluginView[];
    /** the PC has answered, so an empty list is a fact */
    loaded: boolean;
    error: string | null;
    job: JobStatus | null;
    /** the game running now, if any */
    playingId: string | null;
    /** the game the address names, compared here with the PC's list */
    gameId: string | null;
    mayChange: boolean | undefined;
    api: Pick<PluginsApi, 'startJob' | 'cancelJob'>;
    onOpen: (gameId: string) => void;
    /** the address names no game: drop it from the address */
    onCorrect: () => void;
    onPlugins: () => void;
}

/** Opening a game shows it from its top; coming back to the list returns to where it was left
 * (SETTINGS-226). The scrolling element is the Settings page around this one. */
function useKeptScroll(open: boolean, root: RefObject<HTMLDivElement | null>) {
    const kept = useRef<number | null>(null);
    useLayoutEffect(() => {
        const scroller = root.current?.closest<HTMLElement>('.settings-page');
        if (!scroller) return;
        if (open) {
            kept.current ??= scroller.scrollTop;
            scroller.scrollTop = 0;
        } else if (kept.current !== null) {
            scroller.scrollTop = kept.current;
            kept.current = null;
        }
    }, [open, root]);
}

function GameRow(props: { entry: GameEntry; playing: boolean; onOpen: (id: string) => void }) {
    const { entry, playing } = props;
    return (
        <li>
            <a
                className="settings-row"
                href={hashOfGame(entry.game.id)}
                onClick={e => {
                    e.preventDefault();
                    props.onOpen(entry.game.id);
                }}
            >
                <span className="settings-row-title">{entry.game.title}</span>
                {playing && (
                    <span className="settings-state">
                        <span aria-hidden="true">● </span>Playing
                    </span>
                )}
                <span className="settings-chevron">
                    <SettingsIcon name="chevron" size={16} />
                </span>
            </a>
        </li>
    );
}

/** What the list keeps while a game's page is shown over it: the text typed and the groups open. */
interface ListView {
    query: string;
    setQuery: (q: string) => void;
    opened: ReadonlySet<string>;
    toggle: (group: string) => void;
}

function useListView(): ListView {
    const [query, setQuery] = useState('');
    const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
    const toggle = (name: string) => {
        const next = new Set(opened);
        if (!next.delete(name)) next.add(name);
        setOpened(next);
    };
    return { query, setQuery, opened, toggle };
}

function Systems(props: {
    games: readonly GameEntry[];
    searching: boolean;
    opened: ReadonlySet<string>;
    toggle: (group: string) => void;
    playingId: string | null;
    onOpen: (id: string) => void;
}) {
    const { opened, toggle } = props;
    const groups = groupGames(props.games);
    return (
        <ul className="settings-list">
            {groups.map(g => {
                const open = props.searching || opened.has(g.name);
                return (
                    <li key={g.name}>
                        <button
                            type="button"
                            className="settings-row games-group-head"
                            aria-expanded={open}
                            onClick={() => toggle(g.name)}
                        >
                            <span className="settings-row-title">{g.name}</span>
                            <span className="settings-state">
                                {g.games.length} {g.games.length === 1 ? 'game' : 'games'} ·{' '}
                                <span aria-hidden="true">{open ? '▾ ' : '▸ '}</span>
                                {open ? 'Open' : 'Closed'}
                            </span>
                        </button>
                        {open && (
                            <ul className="games-sublist">
                                {g.games.map(e => (
                                    <GameRow
                                        key={e.game.id}
                                        entry={e}
                                        playing={e.game.id === props.playingId}
                                        onOpen={props.onOpen}
                                    />
                                ))}
                            </ul>
                        )}
                    </li>
                );
            })}
        </ul>
    );
}

function GamesList(props: GamesPageProps & { entries: readonly GameEntry[]; view: ListView }) {
    const { entries, playingId } = props;
    const { query, setQuery } = props.view;
    const found = searchGames(entries, query);
    const playing = playingId === null ? undefined : findGame(entries, playingId);
    return (
        <>
            <p className="games-count">{gamesCountLine(entries.length)}</p>
            <label className="settings-group-title" htmlFor="games-find">
                Find a game
            </label>
            <input
                id="games-find"
                className="games-find"
                type="search"
                placeholder="Name or console"
                autoComplete="off"
                value={query}
                onChange={e => setQuery(e.target.value)}
            />
            {playing && (
                <section className="settings-group" aria-label="Playing now">
                    <h3 className="settings-group-title">Playing now</h3>
                    <ul className="settings-list">
                        <GameRow entry={playing} playing onOpen={props.onOpen} />
                    </ul>
                </section>
            )}
            <section className="settings-group" aria-label="Systems">
                <h3 className="settings-group-title">Systems</h3>
                {found.length === 0 ? (
                    <p className="games-note">No game matches “{query.trim()}”.</p>
                ) : (
                    <Systems
                        games={found}
                        searching={query.trim() !== ''}
                        opened={props.view.opened}
                        toggle={props.view.toggle}
                        playingId={playingId}
                        onOpen={props.onOpen}
                    />
                )}
            </section>
        </>
    );
}

/** The Games page, or the page of the game the address names. */
export function GamesPage(props: GamesPageProps) {
    const root = useRef<HTMLDivElement>(null);
    const view = useListView();
    const entries = useMemo(() => gamesOf(props.plugins), [props.plugins]);
    const entry = props.gameId === null ? undefined : findGame(entries, props.gameId);
    const { loaded, gameId, onCorrect } = props;
    /* an address naming no game, once the PC's list is known, shows the list and says so */
    useEffect(() => {
        if (loaded && gameId !== null && entry === undefined) onCorrect();
    }, [loaded, gameId, entry, onCorrect]);
    useKeptScroll(entry !== undefined, root);
    if (!loaded) {
        return props.error === null ? (
            <p className="games-note">Looking for games…</p>
        ) : (
            <p className="games-note is-error" role="alert">
                {props.error}
            </p>
        );
    }
    return (
        <div className="games-page" ref={root}>
            {entry ? (
                <GamePage
                    entry={entry}
                    job={props.job}
                    mayChange={props.mayChange}
                    api={props.api}
                    onPlugins={props.onPlugins}
                />
            ) : (
                <GamesList {...props} entries={entries} view={view} />
            )}
        </div>
    );
}
