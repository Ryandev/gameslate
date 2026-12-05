/**
 * A least-recently-used cache bounded by the bytes its values hold. The sandbox's heap is capped
 * at about 1 GB (the QuickJS WebAssembly module's ceiling, whatever its memory limit), and a 4K
 * texture pack decodes to 64 MB a texture: unbounded caches ran a builder out of memory after
 * ~180 maps on the PC. Caching changes only how often a texture is decoded, never what's drawn.
 */
export class ByteBoundedCache<V> {
    private readonly entries = new Map<string, { value: V; bytes: number }>();
    private total = 0;

    constructor(
        private readonly budgetBytes: number,
        private readonly sizeOf: (value: V) => number,
    ) {}

    /** The cached value (refreshing its place), or undefined when it isn't cached. */
    get(key: string): V | undefined {
        const entry = this.entries.get(key);
        if (!entry) return undefined;
        this.entries.delete(key);
        this.entries.set(key, entry);
        return entry.value;
    }

    set(key: string, value: V): void {
        const old = this.entries.get(key);
        if (old) this.total -= old.bytes;
        this.entries.delete(key);
        const bytes = this.sizeOf(value);
        this.entries.set(key, { value, bytes });
        this.total += bytes;
        /* the oldest first; the newest stays even when it alone is over the budget */
        for (const [k, e] of this.entries) {
            if (this.total <= this.budgetBytes || k === key) break;
            this.entries.delete(k);
            this.total -= e.bytes;
        }
    }

    /** the bytes its values hold now */
    get bytes(): number {
        return this.total;
    }
}
