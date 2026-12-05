/*
 * The order to visit several stops in (the travelling salesman problem, open path from the
 * player): nearest stop first, then 2-opt, which reverses any stretch of the order that makes the
 * total shorter. Near-optimal and instant for the few dozen stops a map has.
 */

/** Stops in visiting order, starting nearest `start`; `distance` is the walk between two points. */
export function orderStops<T>(
    start: T,
    stops: readonly T[],
    distance: (a: T, b: T) => number,
): T[] {
    /* work on indices: -1 is the start, 0…n-1 the stops */
    const point = (i: number): T => (i < 0 ? start : (stops[i] ?? start));
    const memo = new Map<number, number>();
    const d = (a: number, b: number): number => {
        const key = (a + 1) * (stops.length + 1) + (b + 1);
        let v = memo.get(key);
        if (v === undefined) {
            v = distance(point(a), point(b));
            memo.set(key, v);
        }
        return v;
    };
    const order = nearestFirst(stops.length, d);
    twoOpt(order, d);
    return order.map(point);
}

function nearestFirst(n: number, d: (a: number, b: number) => number): number[] {
    const left = Array.from({ length: n }, (_, i) => i);
    const order: number[] = [];
    let at = -1;
    while (left.length > 0) {
        let best = 0;
        left.forEach((s, i) => {
            if (d(at, s) < d(at, left[best] ?? s)) best = i;
        });
        const [next] = left.splice(best, 1);
        if (next === undefined) break;
        order.push(next);
        at = next;
    }
    return order;
}

/* Reverse order[i..j] whenever that shortens the open path start → order[0] → … → last. */
function twoOpt(order: number[], d: (a: number, b: number) => number): void {
    const at = (k: number): number => (k < 0 ? -1 : (order[k] ?? -1));
    const tail = (k: number, next: number) => (next < order.length ? d(at(k), at(next)) : 0);
    for (let improved = true; improved;) {
        improved = false;
        for (let i = 0; i < order.length - 1; i++) {
            for (let j = i + 1; j < order.length; j++) {
                const before = d(at(i - 1), at(i)) + tail(j, j + 1);
                const after =
                    d(at(i - 1), at(j)) + (j + 1 < order.length ? d(at(i), at(j + 1)) : 0);
                if (after + 1e-9 < before) {
                    order.splice(i, j - i + 1, ...order.slice(i, j + 1).reverse());
                    improved = true;
                }
            }
        }
    }
}
