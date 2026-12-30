import { useEffect, useState } from 'react';
import type { FileGrant, JobStatus, PluginsResponse, ReadPlace } from '@mabelguide/sdk';
import { usePlugins, type PluginsApi } from './usePlugins.js';
import { buildingForOther, mapsJobOf } from './useMapsJob.js';
import type { ConsentState } from '../session/consent-messages.js';
import { placesOf } from '../panels/readGroups.js';
import { questionFor, type BuildQuestionFacts } from '../panels/buildQuestionRules.js';

/**
 * What the Map shows about building a game's maps while it has no map to show (MAP-45, MAP-82):
 * the PC's build, and the ask to let its plugin read the game's files when the player hasn't yet,
 * which is what holds the build the PC would otherwise start by itself on launch (MAP-80).
 */
export interface MapsAsk {
    /** everything read, folder by folder, and the PC's home folder for the `~` (FILES-34, 38) */
    places: readonly ReadPlace[];
    home: string | undefined;
    grants: readonly FileGrant[];
    problem: string | null;
    /** records the yes (FILES-08), then starts the build; throws the PC's reason */
    allow: (grants: readonly FileGrant[]) => Promise<void>;
}

/* the PC's reason with the game it was said of: never shown under another game (MAP-89) */
interface Refusal {
    gameId: string;
    reason: string;
}

/* the ask for a game whose plugin builds maps but isn't allowed its files, or null */
function askFor(
    data: PluginsResponse,
    gameId: string,
    api: PluginsApi,
    onRefused: (refusal: Refusal | null) => void,
): MapsAsk | null {
    if (data.job?.state === 'running') return null;
    const plugin = data.plugins.find(p => p.games.some(g => g.id === gameId));
    const game = plugin?.games.find(g => g.id === gameId);
    /* the folder the PC says holds the game's files (MAP-88), never a partial one */
    const folder = game?.build?.folder;
    if (!plugin || !game || folder === undefined || folder === null) return null;
    if (!plugin.features.assets.on || plugin.files.accepted) return null;
    if (game.blocked || game.maps.state !== 'none') return null;
    const { grants, problem } = plugin.files;
    return {
        places: placesOf(plugin.files),
        home: data.home,
        grants,
        problem,
        allow: async shown => {
            onRefused(null);
            await api.acceptFiles(plugin.id, shown);
            /* the ask is gone once the files are accepted: the reason is held for the Map (MAP-89) */
            try {
                await api.startJob(gameId, folder);
                /* a yes here takes back a Not now, once the build started (FIRSTRUN-12) */
                if (game.build?.declined) await api.buildAnswer(gameId, plugin.id, false);
            } catch (e: unknown) {
                /* Reported: the PC's reason is held for the Map to say (MAP-89) */
                onRefused({ gameId, reason: e instanceof Error ? e.message : String(e) });
            }
        },
    };
}

/** how long the Map looks every second after it opens, for a build the PC started at once (MAP-98) */
const EARLY_LOOK_MS = 10_000;

/* the Map's own ask (MAP-82) and its own button (FIRSTRUN-12): quiet while the build question is
 * asked, which is shown in place of MAP-82's ask (FIRSTRUN-10), and for a page that may not change */
function asks(o: {
    data: PluginsResponse | null;
    gameId: string | null;
    mayChange: boolean;
    question: QuestionFacts;
    api: PluginsApi;
    setRefusal: (refusal: Refusal | null) => void;
}): { ask: MapsAsk | null; own: BuildQuestionFacts | null; said: BuildQuestionFacts | null } {
    const { data, gameId, question } = o;
    const shown = questionFor({ data, gameId, ...question });
    /* what the Map says itself: where the files are not found, and, to a page that may not answer,
     * that the question is answered elsewhere (FIRSTRUN-13, 15); never a pop-up */
    const said = shown?.kind === 'not-found' || (shown && !o.mayChange) ? shown : null;
    if (!o.mayChange || shown?.kind === 'ask' || !data || gameId === null)
        return { ask: null, own: null, said };
    return {
        ask: askFor(data, gameId, o.api, o.setRefusal),
        own: questionFor({ data, gameId, ...question, ignoreNo: true }),
        said,
    };
}

const reasonFor = (refusal: Refusal | null, gameId: string | null): string | null =>
    refusal?.gameId === gameId ? refusal.reason : null;

/** What the Map needs to know of the build question (FIRSTRUN-10 to 12): whether the game is being
 * read, and the read question's state. */
export interface QuestionFacts {
    reading: boolean;
    consent: ConsentState | null;
}

/** `mayChange`: this page may change plugins (PAIRING-16, 17); one that may not is offered no ask.
 * While the build question is asked (the shell shows it), the Map's own ask stays quiet: it is
 * shown in place of MAP-82's ask (FIRSTRUN-10); after a Not now, `own` is the build the Map offers
 * itself (FIRSTRUN-12). */
export function useMapsBuild(
    gameId: string | null,
    wanted: boolean,
    mayChange: boolean,
    question: QuestionFacts = { reading: false, consent: null },
): {
    job: JobStatus | null;
    ask: MapsAsk | null;
    refused: string | null;
    /** the other game the PC is building maps for, which this game waits on (MAP-578) */
    elsewhere: string | null;
    own: BuildQuestionFacts | null;
    /** what the Map says in words: files not found, or the answer is elsewhere */
    said: BuildQuestionFacts | null;
    api: PluginsApi;
} {
    const [early, setEarly] = useState(true);
    const [refusal, setRefusal] = useState<Refusal | null>(null);
    useEffect(() => {
        setEarly(true);
        const timer = window.setTimeout(() => setEarly(false), EARLY_LOOK_MS);
        return () => window.clearTimeout(timer);
    }, [gameId]);
    const api = usePlugins(wanted, false, early ? 1000 : undefined);
    const data = wanted ? api.data : null;
    const job = mapsJobOf(data?.job ?? null, gameId, wanted);
    /* "until a build runs" (MAP-89): a running build ends the reason, so it can't return after it */
    const running = data?.job?.state === 'running';
    useEffect(() => {
        if (running) setRefusal(null);
    }, [running]);
    return {
        job,
        refused: job === null && mayChange ? reasonFor(refusal, gameId) : null,
        elsewhere: wanted ? buildingForOther(data, gameId) : null,
        api,
        ...asks({ data, gameId, mayChange, question, api, setRefusal }),
    };
}
