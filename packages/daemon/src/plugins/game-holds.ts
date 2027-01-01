interface Hold {
    pluginId: string;
    gameId: string | undefined;
}

/**
 * What keeps each plugin open (PLUGINLOAD-12): readers' sessions, and a wrapped game that streams. Kept by
 * the plugin and the game and not by an entry, so what holds a plugin holds the one opened in its place, also
 * when an update gives each game a file of its own, or takes it back (PLUGINLOAD-40).
 */
export class GameHolds {
    private readonly holds = new Set<Hold>();

    constructor(
        /** what an entry of the plugin is kept by, as the plugin is loaded now */
        private readonly keyNow: (pluginId: string, gameId: string | undefined) => string,
    ) {}

    get total(): number {
        return this.holds.size;
    }

    on(key: string): number {
        return [...this.holds].filter(held => this.keyOf(held) === key).length;
    }

    /** the returned call lets go, once; `whenOver` is told each key that nothing holds any more */
    take(hold: Hold, whenOver: (key: string) => void): () => void {
        const its = { ...hold };
        const first = this.keyOf(its);
        this.holds.add(its);
        return () => {
            if (!this.holds.delete(its)) return;
            for (const key of new Set([first, this.keyOf(its)]))
                if (this.on(key) === 0) whenOver(key);
        };
    }

    private keyOf({ pluginId, gameId }: Hold): string {
        return this.keyNow(pluginId, gameId);
    }
}
