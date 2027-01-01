import {
    applyMissionLabels,
    packToData,
    packViewsFor,
    type GamePack,
    type GameState,
    type ServedPackData,
    type ServerWsMessage,
} from '@mabelguide/sdk';
import { packsSource, type PackAnswer, type PackSource } from './pack-source.js';
import { NO_LOCATION_NAMES, type LocationNameSource } from './location-names.js';
import { PluginNotOpen } from '../plugins/plugin-opener.js';
import { missionLabelsFor, type MissionLabelSource } from './mission-labels.js';

type ViewsMessage = Extract<ServerWsMessage, { type: 'pack:views' }>;

/** The plugin build a game's pack comes from: the one whose code reads and describes its state. */
export interface PackProvider {
    id: string;
    version: string;
}

/*
 * The packs the loaded plugins provide: their data for `/api/packs/<id>`, and their views of the
 * live state, run here so the web app runs no game code. Both carry the mission labels extracted
 * on this PC (mission-labels.ts), so the app and the AI name a mission alike.
 */
export class PackCatalog {
    private readonly source: PackSource;
    /* each game's answer, asked once for as long as this catalogue lives: a catalogue is made at
     * each load, so a failed open is remembered until the plugins reload (GAMECODE-14, 16) */
    private readonly answers = new Map<string, PackAnswer>();
    private readonly assetGameIds: ReadonlySet<string>;
    private lastSent: string | null = null;
    private readonly failing = new Set<string>();
    /* the labels problem last logged per game, so a problem is logged once, not every poll */
    private readonly labelsReported = new Map<string, string | null>();
    private locationNames: LocationNameSource = NO_LOCATION_NAMES;

    /** `packs`: the loaded plugins' packs, or the source that hands them out (`packSourceOf`);
     * `assetGameIds`: the games a loaded plugin's asset code builds from the player's files;
     * `providers`: each game's plugin (`packProvidersOf`). */
    constructor(
        packs: readonly GamePack[] | PackSource,
        assetGameIds: Iterable<string>,
        private readonly missionLabels: MissionLabelSource,
        private readonly providers: ReadonlyMap<string, PackProvider>,
    ) {
        this.source = 'lists' in packs ? packs : packsSource(packs);
        this.assetGameIds = new Set(assetGameIds);
    }

    /* the one place a pack is asked for: only for a game the source lists, and once */
    private answerOf(gameId: string): PackAnswer | undefined {
        if (!this.source.lists(gameId)) return undefined;
        let answer = this.answers.get(gameId);
        if (!answer) {
            answer = this.source.ask(gameId);
            if (answer.kind !== 'passing') this.answers.set(gameId, answer);
            if (answer.kind === 'unreadable') {
                console.error(`[plugins] ${gameId}: pack couldn't be read: ${answer.reason}`);
            }
        }
        return answer;
    }

    private resolvedOf(gameId: string): GamePack | undefined {
        const answer = this.answerOf(gameId);
        return answer?.kind === 'pack' ? answer.resolved : undefined;
    }

    /** Why the game's pack couldn't be read, or undefined: the page says so, never waits (GAMECODE-16). */
    unreadableReason(gameId: string): string | undefined {
        const answer = this.answerOf(gameId);
        return answer?.kind === 'unreadable' || answer?.kind === 'passing'
            ? answer.reason
            : undefined;
    }

    /** Where the names of each game's locations, as built on this PC, come from: handed to the
     * pack's code beside the state (MISSIONS-32). None until set. A setter, not a constructor
     * parameter: the constructor is at its limit. */
    useLocationNames(source: LocationNameSource): this {
        this.locationNames = source;
        return this;
    }

    /** Whether a loaded plugin provides this game's pack. */
    provides(gameId: string): boolean {
        return this.source.lists(gameId);
    }

    /** The plugin build that provides the game's pack, or undefined without the pack. */
    findProvider(gameId: string): PackProvider | undefined {
        return this.source.lists(gameId) ? this.providers.get(gameId) : undefined;
    }

    /** The pack's catalogue as declared (no labels applied), or undefined without the pack. */
    findCatalogue(gameId: string): GamePack['catalogue'] | undefined {
        return this.resolvedOf(gameId)?.catalogue;
    }

    /** The pack as served, its mission titles labelled, or why the labels aren't shown. */
    findData(gameId: string): ServedPackData | undefined {
        const answer = this.answerOf(gameId);
        if (answer?.kind !== 'pack') return undefined;
        const pack = answer.written;
        const data = packToData(pack);
        const { labels, problem } = this.labelsFor(pack);
        return {
            ...data,
            catalogue: applyMissionLabels(data.catalogue, labels),
            buildsAssets: this.assetGameIds.has(gameId),
            ...(problem ? { missionLabelsProblem: problem } : {}),
        };
    }

    /* broken or stale labels are the player's build, not the plugin: their own log line */
    private labelsFor(pack: GamePack) {
        const result = missionLabelsFor(pack.catalogue, () => this.missionLabels(pack.id));
        if (result.problem !== (this.labelsReported.get(pack.id) ?? null)) {
            if (result.problem) console.error(`[labels] ${pack.id}: ${result.problem}`);
            this.labelsReported.set(pack.id, result.problem);
        }
        return result;
    }

    /** The views message for this state; null for a game without a pack, or a pack whose code throws. */
    viewsMessage(gameId: string, state: GameState): ViewsMessage | null {
        const pack = this.resolvedOf(gameId);
        if (!pack) return null;
        try {
            const views = packViewsFor(
                pack,
                state,
                this.labelsFor(pack).labels,
                this.locationNames(gameId),
            );
            this.failing.delete(gameId);
            return { type: 'pack:views', gameId, views };
        } catch (e) {
            /* Expected: no game of the plugin is being read, so there are no views (PLUGINLOAD-06) */
            if (e instanceof PluginNotOpen) return null;
            /* Recovered: a plugin's bug mustn't take the daemon down: no views until its code works again */
            if (!this.failing.has(gameId)) console.error(`[plugins] ${gameId} views failed:`, e);
            this.failing.add(gameId);
            return null;
        }
    }

    /** The views message when it differs from the last one this returned, else null. */
    changedViewsMessage(gameId: string, state: GameState): ViewsMessage | null {
        const msg = this.viewsMessage(gameId, state);
        if (!msg) return null;
        const encoded = JSON.stringify(msg);
        if (encoded === this.lastSent) return null;
        this.lastSent = encoded;
        return msg;
    }
}
