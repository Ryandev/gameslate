import type { ReactNode } from 'react';
import type { useSettingsGame } from '../hooks/useSettingsGame.js';
import { findGame, gamesOf } from '../settings/games-list.js';
import { hashOfGame, hashOfPlace } from '../settings/settings-route.js';
import { GamesPage } from './GamesPage.js';
import type { SettingsPageProps } from './SettingsSections.js';

/* Games' row in Settings' list, what it opens, and its breadcrumbs: kept out of SettingsPage so
 * the shell's file stays the shell (SETTINGS-220 to 222, 226). */

export type GameNav = ReturnType<typeof useSettingsGame>;

interface Step {
    label: string;
    href: string;
    onGo: () => void;
}

/** What Games asks of the shell around it. */
export interface GamesContext {
    nav: GameNav;
    mayChange: boolean | undefined;
    goGames: () => void;
    goPlugins: () => void;
}

/** The Games page's row: a count beside the title once the PC has answered (SETTINGS-221). With a
 * game open, the page's title is the game's and the steps above it are Games, then the game
 * (SETTINGS-226). */
export function gamesRowOf(
    props: SettingsPageProps,
    ctx: GamesContext,
): {
    title: string;
    badge: string | undefined;
    body: ReactNode;
    steps: readonly Step[] | undefined;
} {
    const { nav } = ctx;
    const data = props.plugins.data;
    const plugins = data?.plugins ?? [];
    const entries = gamesOf(plugins);
    const shown = nav.gameId === null ? undefined : findGame(entries, nav.gameId);
    return {
        title: shown?.game.title ?? 'Games',
        badge: data === null ? undefined : String(entries.length),
        steps: shown && [
            { label: 'Games', href: hashOfPlace('games'), onGo: ctx.goGames },
            { label: shown.game.title, href: hashOfGame(shown.game.id), onGo: () => undefined },
        ],
        body: (
            <GamesPage
                plugins={plugins}
                loaded={data !== null}
                error={props.plugins.error}
                job={data?.job ?? null}
                playingId={props.isGameRunning ? props.gameId : null}
                gameId={nav.gameId}
                mayChange={ctx.mayChange}
                api={props.plugins}
                onOpen={nav.open}
                onCorrect={nav.correct}
                onPlugins={ctx.goPlugins}
            />
        ),
    };
}
