import { MapTrailSchema, type MapTrail } from '@mabelguide/sdk';

/* What a route is on the wire, whichever screen made it: the schema puts its keys in one order.
 * Null for one past the schema's bounds, which the PC refuses and so never tells anyone of. */
function findWireOf(trail: MapTrail | null): string | null {
    if (trail === null) return 'null';
    const parsed = MapTrailSchema.safeParse(trail);
    return parsed.success ? JSON.stringify(parsed.data) : null;
}

/**
 * The routes this screen sent and hasn't heard back. The PC tells every screen of a route, the one
 * that set it too, in the order it got them and without saying whose it is (MAP-602).
 */
export function createSentTrails() {
    let waiting: string[] = [];
    return {
        sent: (trail: MapTrail | null): void => {
            const wire = findWireOf(trail);
            if (wire !== null) waiting.push(wire);
        },
        /** Whose a route from the PC is: `overtaken` is this screen's own, with a newer one of its
         * own still to come, so there is nothing to show for it. */
        heard: (trail: MapTrail | null): 'own' | 'overtaken' | 'another screen' => {
            const at = waiting.findIndex(wire => wire === findWireOf(trail));
            if (at < 0) return 'another screen';
            waiting = waiting.slice(at + 1);
            return waiting.length > 0 ? 'overtaken' : 'own';
        },
        /** A new link: what the old one never answered is not coming. */
        forget: (): void => {
            waiting = [];
        },
    };
}
export type SentTrails = ReturnType<typeof createSentTrails>;

/** A counter that changes on every route, so the same one again still re-shows it.
 * `fromAnotherScreen`: its line and banner show, and this screen's Map stays put (MAP-602). */
export type TrailState = {
    trail: MapTrail | null;
    seq: number;
    fromAnotherScreen?: true;
} | null;

export const ownTrail =
    (trail: MapTrail | null) =>
    (prev: TrailState): TrailState => ({ trail, seq: (prev?.seq ?? 0) + 1 });

/** The route after the PC told of one. */
export function trailHeard(
    prev: TrailState,
    trail: MapTrail | null,
    whose: ReturnType<SentTrails['heard']>,
): TrailState {
    if (whose === 'overtaken') return prev;
    /* already up as this screen's own: its echo, or a new link telling it again */
    const isUp = prev !== null && findWireOf(prev.trail) === findWireOf(trail);
    if (isUp && !prev.fromAnotherScreen) return prev;
    const next = { trail, seq: (prev?.seq ?? 0) + 1 };
    return whose === 'own' ? next : { ...next, fromAnotherScreen: true };
}
