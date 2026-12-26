import type { PluginManifest } from '@gameslate/sdk';
import { addedPrograms } from './consent-decision.js';
import type { Pause } from './consent-view.js';
import type { ConsentEntry } from './reading-consents.js';

/* The update pauses the desk holds (SETTINGS-112): which games a plugin update gave programs the
 * earlier Allow never covered, each with an id that stays until it is answered. Split from the
 * desk, which asks it. */

export interface PausedGame {
    owner: PluginManifest;
    gameId: string;
    added: string[];
    pauseId: string;
}

export class UpdatePauses {
    private readonly pauses = new Map<string, Pause>();

    constructor(
        private readonly deps: {
            plugins: () => readonly { manifest: PluginManifest }[] | null;
            entriesFor: (owner: PluginManifest, gameId: string) => readonly ConsentEntry[];
            nextId: () => number;
        },
    ) {}

    private key = (pluginId: string, gameId: string) => `${pluginId}\u0000${gameId}`;

    /** The pause kept for a plugin's game, if any. */
    get(pluginId: string, gameId: string): Pause | undefined {
        return this.pauses.get(this.key(pluginId, gameId));
    }

    /** "Not now" for the update's question. */
    notNow(pluginId: string, gameId: string): void {
        const kept = this.get(pluginId, gameId);
        if (kept) kept.notNow = true;
    }

    /** Every game an update gave programs the earlier Allow never covered (SETTINGS-112). */
    list(): PausedGame[] {
        this.sync();
        const out: PausedGame[] = [];
        for (const { manifest } of this.deps.plugins() ?? []) {
            for (const game of manifest.games) {
                const added = this.addedFor(manifest, game);
                const pause = this.get(manifest.id, game.id);
                if (added.length > 0 && pause)
                    out.push({ owner: manifest, gameId: game.id, added, pauseId: pause.pauseId });
            }
        }
        return out;
    }

    private addedFor(manifest: PluginManifest, game: PluginManifest['games'][number]): string[] {
        return addedPrograms(
            this.deps.entriesFor(manifest, game.id),
            (game.builds ?? []).map(b => b.id),
        );
    }

    /* A pause keeps its id until it is answered; a new set of added programs is a new pause. */
    sync(): void {
        const live = new Set<string>();
        for (const { manifest } of this.deps.plugins() ?? []) {
            for (const game of manifest.games) {
                const added = this.addedFor(manifest, game);
                if (added.length === 0) continue;
                const key = this.key(manifest.id, game.id);
                live.add(key);
                const said = added.join(',');
                const kept = this.pauses.get(key);
                if (!kept || kept.added !== said)
                    this.pauses.set(key, {
                        pauseId: `u${this.deps.nextId()}`,
                        added: said,
                        notNow: false,
                    });
            }
        }
        for (const key of [...this.pauses.keys()]) if (!live.has(key)) this.pauses.delete(key);
    }
}
