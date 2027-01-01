import { guard } from '@mabelguide/sdk';
import { monotonicMs } from '@mabelguide/sources';
import type { FolderHost } from '../game-folders/folder-host.js';
import type { PcGameFolders, RunningFolderSource } from '../game-folders/game-folders.js';
import {
    listedFrom,
    lookForListing,
    type ListingLook,
    type LookAsk,
    type LookFound,
} from './listing-look.js';

/*
 * When the plugin list looks at the disk (docs/specs/settings.md, SETTINGS-642, 643, 679, 851, 852).
 * One look serves every request made within its lifetime, those made while it runs included, and a
 * request waits for it without holding the daemon: on 2026-12-29 the look was made on the event loop
 * and stopped the live game for up to 21.8 s on a busy PC.
 */

/** How old a look may be, from when it began, when a request comes: the list is never further
 * behind the disk than this as the request is made. */
export const LOOK_LIFETIME_MS = 2000;

/** Who looks at the disk for the list. */
export interface ListingDisk {
    /** the system's rules and the record of agreed folders, as the daemon holds them: neither
     * looks at a game's folder to answer */
    live(): { host: FolderHost; running?: RunningFolderSource | undefined };
    /** one look; asked for one at a time */
    look(ask: LookAsk): Promise<LookFound>;
    /** whether a thread is still held by the disk, a look under way or given up on and not ended:
     * a process that ends then waits for it for ever (SETTINGS-891). A disk with no thread has none. */
    held?(): boolean;
}

/** Looks on this thread, holding it: for tests and tools with no thread to look on. The daemon's
 * looks elsewhere (`listingThread`). */
export function diskOnThisThread(
    gameFolders: () => PcGameFolders,
    log: (line: string) => void,
): ListingDisk {
    let first: PcGameFolders | null = null;
    return {
        live: () => (first ??= gameFolders()),
        look: ask => Promise.resolve(lookForListing(gameFolders(), ask, log)),
    };
}

interface Taken {
    startedAt: number;
    /** what the look was true of: another stamp since means it says too little */
    stamp: string;
    look: Promise<ListingLook>;
    done: boolean;
}

export class ListingLooks {
    private generation = 0;
    private last: Taken | null = null;
    private stopped = false;

    constructor(
        private readonly disk: ListingDisk,
        private readonly now: () => number = monotonicMs,
    ) {}

    /** Whether a look is under way, or its thread is still held by a drive (SETTINGS-891). */
    held(): boolean {
        return (this.last !== null && !this.last.done) || (this.disk.held?.() ?? false);
    }

    /** Mabel has agreed to restart: no look starts from here, as one that a drive holds would hold
     * Mabel past its end (STEAMENTRY-31). One under way ends by itself. */
    stopLooking(): void {
        this.stopped = true;
    }

    /** Something the disk says has changed (a plugin set, a finished build, deleted maps): no
     * request is answered from a look made before this. */
    invalidate(): void {
        this.generation += 1;
    }

    /* read afresh each time: a folder agreed to or forgotten by any means shows at once, and so does
     * the PC's word on where the player's own files are (FILES-19) */
    private stamp(): string {
        const { host, running } = this.disk.live();
        return `${this.generation}|${host.buildFoldersProblem() ?? ''}|${host.foldersStamp()}|${running?.stamp() ?? ''}`;
    }

    private begin(ask: LookAsk): Taken {
        guard(!this.stopped, 'Mabel is restarting: it looks at no folder now');
        /* both before the look begins: whatever changes from here on, it may have missed */
        const startedAt = this.now();
        const stamp = this.stamp();
        const found = this.disk.look(ask).then(f => listedFrom(f, this.disk.live()));
        const taken: Taken = {
            startedAt,
            stamp,
            look: found.finally(() => {
                taken.done = true;
            }),
            done: false,
        };
        /* a failed look is told to those who wait for it, and the next request looks again */
        const forgetFailed = () => this.drop(taken);
        /* the failure is the waiting requests' to say: each awaits `look` itself */
        void taken.look.catch(forgetFailed);
        return taken;
    }

    private drop(taken: Taken): void {
        if (this.last === taken) this.last = null;
    }

    /** A look that is true for a request made now. `askNow` is read again after every wait, so the
     * player's blocks are the ones that stand when the list is made. */
    async current(askNow: () => LookAsk): Promise<ListingLook> {
        const askedAt = this.now();
        for (;;) {
            this.last ??= this.begin(askNow());
            const taken = this.last;
            const serves =
                taken.stamp === this.stamp() && askedAt - taken.startedAt < LOOK_LIFETIME_MS;
            if (!serves) {
                /* one look at a time: the next begins when this one has ended. What it found, or why
                 * it failed, is for the requests it serves */
                if (!taken.done) void (await Promise.allSettled([taken.look]));
                this.drop(taken);
                continue;
            }
            const look = await taken.look;
            const stands = taken.stamp === this.stamp();
            /* a folder blocked meanwhile under a name the look never followed: which folder it is
             * must be known before any is said to be allowed (SETTINGS-644) */
            if (stands && askNow().blockedFolders.every(f => look.follows(f))) return look;
            this.drop(taken);
        }
    }
}
