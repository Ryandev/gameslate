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
    /** the button before "Add a phone or tablet": how to set up a game, or the Plugins page */
    action: 'set-up' | 'plugins' | null;
}

/** What the card goes by, read from the link to the PC. */
export interface NowFacts {
    /** the held stream status the whole screen goes by (SHELL-26) */
    stream: StreamStatus;
    live: boolean;
    /** this page can't read the PC's Mabel: the strip above says to reload (SHELL-20) */
    pageStale: boolean;
    /** the name of the game that streams */
    gameTitle: string | null;
    /** the PC's line for a game that runs and isn't read */
    unreadNotice: string | null;
    /** a plugin stopped reading the game that runs (REPORTS-25) */
    readingStopped: boolean;
    consent: ConsentState | null;
    noPlugins: NoPluginsLine;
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
    consentHoldsGame(f.consent) ||
    (f.consent?.blockedAllowed.length ?? 0) > 0;

function pluginsCard(noPlugins: Exclude<NoPluginsLine, null>): NowCard {
    switch (noPlugins) {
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

/** "No game running" is said only when the PC is reached and nothing it says is about a running game. */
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
            action: wantsSetUp(f) ? 'set-up' : null,
        });
    if (f.noPlugins !== null) return pluginsCard(f.noPlugins);
    return card('No game running', {
        hint: 'Start a game and it’ll appear here.',
        action: 'set-up',
    });
}
