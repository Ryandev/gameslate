/** A small binary min-heap of node ids by priority, each id in it once. */
export class Heap {
    private readonly ids: number[] = [];
    private readonly prio: number[] = [];
    /** where each id waiting is in the lists */
    private readonly place = new Map<number, number>();

    get size(): number {
        return this.ids.length;
    }

    /** The lowest priority waiting; Infinity when none is. */
    get least(): number {
        return this.prio[0] ?? Infinity;
    }

    private less(i: number, j: number): boolean {
        return (this.prio[i] ?? Infinity) < (this.prio[j] ?? Infinity);
    }

    private put(i: number, id: number, p: number): void {
        this.ids[i] = id;
        this.prio[i] = p;
        this.place.set(id, i);
    }

    private swap(i: number, j: number): void {
        const [a, b] = [this.ids[i] ?? 0, this.ids[j] ?? 0];
        const [p, q] = [this.prio[i] ?? 0, this.prio[j] ?? 0];
        this.put(i, b, q);
        this.put(j, a, p);
    }

    /** Adds an id, or brings one already waiting forward; one waiting for less stays as it is. */
    push(id: number, p: number): void {
        const waiting = this.place.get(id);
        const at = waiting ?? this.ids.length;
        if (waiting !== undefined && p >= (this.prio[waiting] ?? Infinity)) return;
        this.put(at, id, p);
        for (let i = at; i > 0 && this.less(i, (i - 1) >> 1); i = (i - 1) >> 1) {
            this.swap(i, (i - 1) >> 1);
        }
    }

    pop(): number | undefined {
        const top = this.ids[0];
        if (top === undefined) return undefined;
        const last = this.ids.length - 1;
        this.swap(0, last);
        this.ids.pop();
        this.prio.pop();
        this.place.delete(top);
        for (let i = 0; ;) {
            const l = 2 * i + 1;
            const r = l + 1;
            let m = i;
            if (l < this.ids.length && this.less(l, m)) m = l;
            if (r < this.ids.length && this.less(r, m)) m = r;
            if (m === i) break;
            this.swap(i, m);
            i = m;
        }
        return top;
    }
}
