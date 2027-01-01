/*
 * Holds what one guest may add to its engine's memory. The engine's own limit
 * (`setMemoryLimit`) doesn't see the size of what a guest holds, only how many pieces, so a guest
 * filling its memory with large ones went on for many times its limit, and for many times its time.
 */

const PAGE_BYTES = 65_536;

/* The engine asks for more than it needs (a fifth of what it has, in steps), and its heap is never
 * packed full: twice the limit is room for a guest that keeps to it. */
const ROOM = 2;

export class GuestGrowth {
    private grownBytes = 0;
    private refused = false;

    constructor(
        /* shared by every guest of the engine, so only what this one adds is counted */
        private readonly memory: WebAssembly.Memory,
        private readonly limitBytes: number,
    ) {}

    /** whether the memory was kept from growing during the last `during` */
    get wasRefused(): boolean {
        return this.refused;
    }

    /** Runs the guest's code with its growth held. The engine grows its memory through this very
     * object, and takes a throw for "no more memory", as when the memory's own maximum is reached. */
    during<T>(run: () => T): T {
        const { memory } = this;
        this.refused = false;
        memory.grow = pages => this.grow(pages);
        try {
            return run();
        } finally {
            /* back to the memory's own `grow`; the answer is always true for a property set above */
            void Reflect.deleteProperty(memory, 'grow');
        }
    }

    private grow(pages: number): number {
        const added = pages * PAGE_BYTES;
        try {
            if (this.grownBytes + added > this.limitBytes * ROOM)
                throw new RangeError('over the memory a guest may have');
            const before = WebAssembly.Memory.prototype.grow.call(this.memory, pages);
            this.grownBytes += added;
            return before;
        } catch (e) {
            /* noted and thrown on: the engine tries a smaller step, then fails the guest's allocation */
            this.refused = true;
            throw e;
        }
    }
}
