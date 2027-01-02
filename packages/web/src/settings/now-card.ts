import type { NoPluginsLine, StreamStatus } from '../banners/NoGameBanner.js';
import {
    consentHoldsGame,
    consentReadingGame,
    consentSpeaksOf,
} from '../banners/ConsentBanners.js';
import type { ConsentState } from '../session/consent-messages.js';

/** What the card at the top of Settings says is happening now (SETTINGS-167, 896 to 899). */
export interface NowCard {
    /** a game is being shown: its line has the green dot */
    playing: boolean;
    title: string;
    hint: string | null;
    /** the button before "Add a phone or tablet": how to set up a game, what to try when one
     * isn't read, or the Plugins page */
    action: 'set-up' | 'no-show' | 'plugins' | null;
}

/** What the link to the PC says is happening, as the shell holds it (SETTINGS-897, 898). */
export interface NowLink {
    /** the held stream status the whole screen goes by (SHELL-26) */
    stream: StreamStatus;
    live: boolean;
    /** this page can't read the PC's Mabel: the strip above says to reload (SHELL-20) */
    pageStale: boolean;
    /** the PC's line for a game that runs and isn't read */
    unreadNotice: string | null;
    /** a plugin stopped reading the game that runs (REPORTS-25) */
    readingStopped: boolean;
    /** the PC reads a game that has sent nothing for as long as the page waits (FIRSTRUN-22) */
    gameSilent: boolean;
    consent: ConsentState | null;
    /** null when not known */
    devices: number | null;
}

/** What the card goes by. */
export interface NowFacts extends NowLink {
    /** the name of the game that streams */
    gameTitle: string | null;
    /** what to say of the plugins: `asking` until the PC's list has come, `unread` when it couldn't */
    noPlugins: NoPluginsLine | 'asking' | 'unread';
    /** the PC's system, which says how a game is started there; absent until the PC says */
    pcOs?: 'windows' | 'other' | undefined;
}

const card = (title: string, more: Partial<NowCard> = {}): NowCard => ({
    playing: false,
    title,
    hint: null,
    action: null,
    ...more,
});

/* A COPY of the two fixed ends of the daemon's `launchThroughMabel` (attach/direct-attach.ts), whose
 * notice says a game was started without Mabel: tests/now-card-launch.test.ts fails when they drift. */
const STARTED_WITHOUT_MABEL = /^Launch .+ through Mabel to read it/s;

/** Whether how to set up a game is the way on: the game was started without Mabel, and no line of its
 * own (a pause, a question) says something else about it. */
const wantsSetUp = (f: NowFacts): boolean =>
    f.unreadNotice !== null &&
    STARTED_WITHOUT_MABEL.test(f.unreadNotice) &&
    !consentSpeaksOf(f.consent, f.unreadNotice);

/* a game runs that isn't shown: it waits for an answer, is blocked, can't be read, or its plugin stopped */
const runsUnread = (f: NowFacts): boolean =>
    f.unreadNotice !== null ||
    f.readingStopped ||
    f.gameSilent ||
    consentHoldsGame(f.consent) ||
    (f.consent?.blockedAllowed.length ?? 0) > 0;

function pluginsCard(noPlugins: Exclude<NowFacts['noPlugins'], null>): NowCard {
    switch (noPlugins) {
        case 'asking':
            return card('Checking for a game…');
        case 'unread':
            return card('Can’t tell if a game is running', {
                hint: 'Your PC didn’t say which plugins it has. Trying again…',
            });
        case 'coming':
            return card('No game plugins yet', { hint: 'They’re on their way.' });
        case 'failed':
            return card('No game plugins', {
                hint: 'They couldn’t be installed.',
                action: 'plugins',
            });
        case 'add':
            return card('No game plugins', {
                hint: 'Mabel needs one to read a game.',
                action: 'plugins',
            });
    }
}

/** "No game running" is said only when the PC is reached, a plugin is there to see one, and nothing the
 * PC says is about a running game. */
export function nowCard(f: NowFacts): NowCard {
    if (f.pageStale) return card('Can’t read your PC');
    if (f.stream === 'streaming')
        return card(`Playing ${f.gameTitle ?? 'a game'}`, { playing: true });
    if (f.stream === 'unknown') return card('Connecting…');
    if (!f.live) return card('Can’t reach your PC', { hint: 'Trying again…' });
    const reading = consentReadingGame(f.consent);
    if (reading !== null) return card(`Waiting for ${reading}…`);
    if (runsUnread(f))
        return card('A game is running, but Mabel isn’t reading it', {
            action: wantsSetUp(f) ? 'set-up' : 'no-show',
        });
    if (f.noPlugins !== null) return pluginsCard(f.noPlugins);
    return card('No game running', {
        /* on Linux only a game started through Mabel is read (SETTINGS-914) */
        hint:
            f.pcOs === 'other'
                ? 'On Linux, start your game through Mabel and it’ll appear here.'
                : 'Start a game and it’ll appear here.',
        action: 'set-up',
    });
}
