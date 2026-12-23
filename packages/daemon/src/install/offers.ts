import type { InstallOffer, KnownPlugin } from '@gameslate/sdk';
import { knownEntry, knownView, type KnownEntry } from './known-plugins.js';

/*
 * The offer to install a known plugin when a game it serves is running (docs/specs/settings.md,
 * SETTINGS-101, 123). The match is made here, on this PC, between the build ids of the programs
 * running now and the build ids the core's index lists for plugins that aren't installed. An
 * uninstalled plugin adds nothing else to the scan (no executable name, no text, no code), the
 * match asks no one, and the offer makes no request: only Install does.
 */

/** How long a look at the running programs is reused: a screen polls the offer. */
export const SCAN_REUSE_MS = 5000;

export interface OffersOptions {
    /** the core's index (tests pass their own) */
    index: readonly KnownEntry[];
    /** the plugins that may be installed now: no loaded copy, no record (SETTINGS-89) */
    uninstalled: () => readonly KnownPlugin[];
    /** the build ids of what is running now (offer-scan.ts) */
    runningBuildIds: () => ReadonlySet<string>;
    now: () => number;
}

const keyOf = (pluginId: string, gameId: string) => `${pluginId}\u0000${gameId}`;

export class InstallOffers {
    /* "Not now": per plugin and game, in memory, until Settings → Plugins opens (SETTINGS-101) */
    private readonly silenced = new Set<string>();
    private seen: ReadonlySet<string> = new Set();
    private seenAt = -Infinity;

    constructor(private readonly opts: OffersOptions) {}

    /** The first offer not silenced, or null (SETTINGS-101: one offer). */
    current(): InstallOffer | null {
        const running = this.running();
        if (running.size === 0) return null;
        for (const plugin of this.opts.uninstalled()) {
            const entry = knownEntry(plugin.id, this.opts.index);
            if (!entry || plugin.blocked) continue;
            for (const game of entry.manifest.games) {
                const served = (game.builds ?? []).some(b => running.has(b.id));
                if (served && !this.silenced.has(keyOf(plugin.id, game.id))) {
                    return { plugin: knownView(entry), game: { id: game.id, title: game.title } };
                }
            }
        }
        return null;
    }

    /** Not now for this plugin's game. */
    notNow(pluginId: string, gameId: string): void {
        this.silenced.add(keyOf(pluginId, gameId));
    }

    /** Settings → Plugins opened: every Not now ends (the list there offers the plugin anyway). */
    settingsOpened(): void {
        this.silenced.clear();
    }

    private running(): ReadonlySet<string> {
        const now = this.opts.now();
        if (now - this.seenAt >= SCAN_REUSE_MS) {
            this.seen = this.opts.runningBuildIds();
            this.seenAt = now;
        }
        return this.seen;
    }
}
