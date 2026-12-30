import type { MonoQuery } from '@mabelguide/sdk';

export type ClassQuery = MonoQuery[string];

export const fullName = (namespace: string, name: string): string =>
    namespace === '' ? name : `${namespace}.${name}`;

/** A class as the query names it: `Play.Outer/Inner` for one inside another. */
export const nameOf = ({ namespace, name }: ClassQuery): string => fullName(namespace ?? '', name);

/** Its names from the outermost in. Mono keeps a namespace only on that one: `Play.Outer`, `Inner`. */
export const pathOf = (q: ClassQuery): string[] => nameOf(q).split('/');

/** Where classes are nested, as Mono says: kept, since a class in another never moves. */
export class Nesting {
    /* the class each outer class is itself in, 0 for none */
    private readonly outers = new Map<number, number>();

    /**
     * Whether a class in `outer` (0 for none) is where the path says, out to one that is in no other.
     * Asked only of a finished class: Mono makes a class together with those it is in, so by then what
     * they are in is final.
     */
    isAt(
        path: readonly string[],
        outer: number,
        names: ReadonlyMap<number, string>,
        readOuter: (at: number) => number,
    ): boolean {
        let at = outer;
        for (const name of path.slice(0, -1).reverse()) {
            if (names.get(at) !== name) return false;
            const next = this.outers.get(at) ?? readOuter(at);
            this.outers.set(at, next);
            at = next;
        }
        return at === 0;
    }
}
