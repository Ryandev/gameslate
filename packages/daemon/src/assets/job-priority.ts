import type { AssetDescriptor } from '@gameslate/sdk';

/*
 * The player entering a place while a build runs (MAP-330 to MAP-332): the parts still waiting
 * that build it go to the front. Parts already taken off the queue are being built and finish;
 * the others keep their order, so a player moving back and forth reorders the same parts and
 * builds none twice.
 */

/** Moves the waiting parts that name `place` to the front of `queue`, in place (builders share
 * the array) and in their listed order; the rest follow in theirs. */
export function bringForward(
    queue: Array<Pick<AssetDescriptor, 'locations'>>,
    place: string | null,
): void {
    if (!place) return;
    const names = (a: Pick<AssetDescriptor, 'locations'>) => a.locations?.includes(place) === true;
    const first = queue.filter(names);
    if (first.length === 0) return;
    queue.splice(0, queue.length, ...first, ...queue.filter(a => !names(a)));
}

/** The part of the cog's job the place concerns. */
interface PlaceJob {
    status: { state: string; gameId: string; gentle?: boolean; resting?: boolean };
    running: { enterPlace?(place: string | null): void; hurry?(): void } | null;
    /** the game quit before the worker started: it starts as an ordinary build (MAP-465) */
    hurried?: boolean;
    /** the place the player entered since the job began, for a worker not started yet */
    enteredPlace?: string | null;
}

/** The player entered `place` in `gameId`: the running build of that game is told (MAP-332), and
 * the place is kept for a worker not started yet (it is still fetching its downloads). A build
 * of another game, or one that has ended, is told nothing. */
export function tellPlace(job: PlaceJob, gameId: string, place: string | null): void {
    if (job.status.state !== 'running' || job.status.gameId !== gameId) return;
    job.enteredPlace = place;
    job.running?.enterPlace?.(place);
}

/** `gameId` quit: its running gentle build stops resting and reads as an ordinary one (MAP-464),
 * or starts as one when its worker is not started yet (MAP-465). Any other job is left alone. */
export function tellGameStopped(job: PlaceJob | null, gameId: string): void {
    if (!job || job.status.state !== 'running' || job.status.gameId !== gameId) return;
    if (job.status.gentle !== true) return;
    job.hurried = true;
    job.status.gentle = false;
    job.status.resting = false;
    job.running?.hurry?.();
}

/** What the player did before the job's worker started: the place entered (`firstLocation`), and
 * the game quitting, which makes the build an ordinary one (MAP-465). */
export function startingAt(job: PlaceJob): { firstLocation?: string; gentle?: false } {
    return {
        ...(job.enteredPlace ? { firstLocation: job.enteredPlace } : {}),
        ...(job.hurried ? { gentle: false } : {}),
    };
}

const PLACE_MESSAGE = 'gameslate-place';

export interface PlaceMessage {
    type: typeof PLACE_MESSAGE;
    place: string | null;
}

/** What the daemon posts to a running build's worker when the player enters a place. */
export const placeMessage = (place: string | null): PlaceMessage => ({
    type: PLACE_MESSAGE,
    place,
});

/** A message from the daemon read as a place, or null when it is not one. */
export function readPlaceMessage(message: unknown): { place: string | null } | null {
    if (typeof message !== 'object' || message === null) return null;
    if (Reflect.get(message, 'type') !== PLACE_MESSAGE) return null;
    const place: unknown = Reflect.get(message, 'place');
    if (place === null || typeof place === 'string') return { place };
    return null;
}
