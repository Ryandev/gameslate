/** A small binary min-heap of node ids by priority. */
export class Heap {
    private readonly ids: number[] = [];
    private readonly prio: number[] = [];

    get size(): number {
        return this.ids.length;
    }

    private less(i: number, j: number): boolean {
        return (this.prio[i] ?? Infinity) < (this.prio[j] ?? Infinity);
    }

    private swap(i: number, j: number): void {
        [this.ids[i], this.ids[j]] = [this.ids[j] ?? 0, this.ids[i] ?? 0];
        [this.prio[i], this.prio[j]] = [this.prio[j] ?? 0, this.prio[i] ?? 0];
    }

    push(id: number, p: number): void {
        this.ids.push(id);
        this.prio.push(p);
        for (let i = this.ids.length - 1; i > 0 && this.less(i, (i - 1) >> 1); i = (i - 1) >> 1) {
            this.swap(i, (i - 1) >> 1);
        }
    }

    pop(): number | undefined {
        const top = this.ids[0];
        const last = this.ids.length - 1;
        this.swap(0, last);
        this.ids.pop();
        this.prio.pop();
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
