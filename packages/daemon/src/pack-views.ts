import {
    applyMissionLabels,
    packToData,
    packViewsFor,
    type GamePack,
    type GameState,
    type ServedPackData,
    type ServerWsMessage,
} from '@gameslate/sdk';
import type { MissionLabelSource } from './mission-labels.js';

type ViewsMessage = Extract<ServerWsMessage, { type: 'pack:views' }>;

/*
 * The packs the loaded plugins provide: their data for `/api/packs/<id>`, and their views of the
 * live state, run here so the web app runs no game code. Both carry the mission labels extracted
 * on this PC (mission-labels.ts), so the app and the AI name a mission alike.
 */
export class PackCatalog {
    private readonly packs: ReadonlyMap<string, GamePack>;
    private readonly assetGameIds: ReadonlySet<string>;
    private lastSent: string | null = null;
    private readonly failing = new Set<string>();

    /** `assetGameIds`: the games a loaded plugin's asset code builds from the player's files. */
    constructor(
        packs: readonly GamePack[],
        assetGameIds: Iterable<string>,
        private readonly missionLabels: MissionLabelSource,
    ) {
        this.packs = new Map(packs.map(p => [p.id, p]));
        this.assetGameIds = new Set(assetGameIds);
    }

    /** The pack as served, its mission titles labelled; throws when the labels are broken. */
    findData(gameId: string): ServedPackData | undefined {
        const pack = this.packs.get(gameId);
        if (!pack) return undefined;
        const data = packToData(pack);
        return {
            ...data,
            catalogue: applyMissionLabels(data.catalogue, this.missionLabels(gameId)),
            buildsAssets: this.assetGameIds.has(gameId),
        };
    }

    /** The views message for this state; null for a game without a pack, or a pack whose code throws. */
    viewsMessage(gameId: string, state: GameState): ViewsMessage | null {
        const pack = this.packs.get(gameId);
        if (!pack) return null;
        try {
            const views = packViewsFor(pack, state, this.missionLabels(gameId));
            this.failing.delete(gameId);
            return { type: 'pack:views', gameId, views };
        } catch (e) {
            /* a plugin's bug mustn't take the daemon down: no views until its code works again */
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
