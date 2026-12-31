import { guardNotNull } from '@mabelguide/sdk';
import { retryDelayMs } from '../session/retryDelay.js';
import {
    CLOSE_UP_BUDGET_BYTES,
    closeUpPlan,
    imageBytes,
    type CloseUpHeld,
    type CloseUpInput,
    type CloseUpPick,
} from './closeUpPlan.js';

/*
 * MAP-614 to MAP-617: the Map's side of the close pictures. `closeUpPlan` chooses; this loads what
 * it names (an `<img>` decoded before it is drawn), drops what it says, asks again for a picture
 * that did not come, and says which are drawn and which have faded in over their flat drawing.
 * No React: the page's hook (`useCloseUp`) feeds it frames and draws its pictures.
 */

/** What the plan is given each time, but for what the loader keeps itself. */
export type CloseUpFrame = Omit<CloseUpInput, 'held' | 'failed' | 'nowMs' | 'wasActive'>;

export interface CloseUpEnv {
    makeImage: () => HTMLImageElement;
    /** the address of a picture; `tries` failed tries so far (a retry has an address of its own) */
    urlOf: (imageId: string, tries: number) => string;
    nowMs: () => number;
    later: (run: () => void, ms: number) => unknown;
    cancel: (handle: unknown) => void;
    /** how long a picture takes to fade in over the flat drawing: 0 with reduced motion */
    fadeMs: number;
}

export interface CloseUpPicture extends CloseUpPick {
    image: HTMLImageElement;
    /** it has faded in: the flat drawing of its cell is cut away now */
    covering: boolean;
}

interface Entry extends CloseUpHeld {
    image: HTMLImageElement;
    bytes: number;
    /** set by the fade's own timer, never worked out from a clock the timer may beat */
    covering: boolean;
}

/* An image id is unique in its game, and a loader belongs to one game, so cell + image id needs no
 * floor: `floorKey` is on the entry, and what a floor held is dropped when the floor changes. */
const keyOf = (pick: CloseUpPick): string => `${pick.cell}\n${pick.imageId}`;

export class CloseUpLoader {
    private readonly entries = new Map<string, Entry>();
    private readonly failed: Record<string, { failures: number; atMs: number }> = {};
    private readonly timers = new Set<unknown>();
    /* Released pictures still in the page: the flat drawing comes back when React commits, and only
     * then do they leave (`flush`), so no frame has neither. Their bytes still count in the budget. */
    private queued: Entry[] = [];
    private frame: CloseUpFrame | null = null;
    private drawList: readonly CloseUpPick[] = [];
    private wasActive = false;
    private disposed = false;

    constructor(
        private readonly env: CloseUpEnv,
        private readonly onChange: () => void,
        /* the Map as it is this instant; the loader's own events (a decode, a retry, a flush) plan
         * from it, never from the frame `update` last got, which the camera may have outrun */
        private readonly liveFrame?: () => CloseUpFrame | null,
    ) {}

    /** The Map as it is now; `null`: nothing here has close pictures, so none is held. */
    update(frame: CloseUpFrame | null): void {
        this.frame = frame;
        this.run();
    }

    /** A new floor is on its way: a late decode is not judged against the old floor's frame. */
    floorChanged(): void {
        this.frame = null;
    }

    /** The decoded pictures the plan says to draw. */
    pictures(): CloseUpPicture[] {
        return this.drawList.flatMap(pick => {
            const entry = this.entries.get(keyOf(pick));
            if (!entry || entry.state !== 'drawn') return [];
            const { cell, imageId, image, covering } = entry;
            return [{ cell, imageId, image, covering }];
        });
    }

    /** Call after the commit that drew `pictures()`: the pictures released since leave the page now,
     * and a load that waited for their memory is planned again. */
    flush(): void {
        if (this.queued.length === 0) return;
        for (const entry of this.queued) this.remove(entry);
        this.queued = [];
        this.runOnLiveFrame();
    }

    /** The Map is gone: everything is let go, no timer is left and nobody is told after. */
    dispose(): void {
        this.disposed = true;
        for (const entry of [...this.entries.values(), ...this.queued]) this.remove(entry);
        this.entries.clear();
        this.queued = [];
        for (const handle of this.timers) this.env.cancel(handle);
        this.timers.clear();
        this.drawList = [];
    }

    /* MAP-628: a run the loader starts itself (not from `update`) first looks at the live frame. */
    private runOnLiveFrame(): void {
        if (this.frame && this.liveFrame) this.frame = this.liveFrame();
        this.run();
    }

    private run(): void {
        if (this.disposed) return;
        const { frame } = this;
        const held = [...this.entries.values()].map((e): CloseUpHeld => ({
            cell: e.cell,
            imageId: e.imageId,
            floorKey: e.floorKey,
            state: e.state,
        }));
        const plan = frame
            ? closeUpPlan({
                  ...frame,
                  held,
                  failed: this.failed,
                  nowMs: this.env.nowMs(),
                  wasActive: this.wasActive,
              })
            : { active: false, draw: [], load: [], drop: held };
        this.wasActive = plan.active;
        let changed = plan.drop.length > 0 || this.drawList.length !== plan.draw.length;
        for (const pick of plan.drop) {
            const entry = this.entries.get(keyOf(pick));
            if (entry) this.release(entry);
        }
        this.drawList = plan.draw;
        if (frame) for (const pick of plan.load) changed = this.start(pick, frame) || changed;
        if (changed) this.onChange();
    }

    /* A drawn picture may be what the page shows in place of a cut flat drawing: it stays until the
     * commit that restores the flat one (`flush`). One never drawn leaves at once. */
    private release(entry: Entry): void {
        this.entries.delete(keyOf(entry));
        if (entry.state === 'drawn') this.queued.push(entry);
        else this.remove(entry);
    }

    private remove(entry: Entry): void {
        entry.image.src = '';
        entry.image.removeAttribute('src');
        entry.image.remove();
    }

    private heldBytes(): number {
        return [...this.entries.values(), ...this.queued].reduce((n, e) => n + e.bytes, 0);
    }

    /** Whether a load began: one that must wait for a queued picture's memory does not, and is
     * planned again by `flush`. */
    private start(pick: CloseUpPick, frame: CloseUpFrame): boolean {
        const size = frame.closeUp.cells[pick.cell]?.images.find(i => i.id === pick.imageId);
        guardNotNull(size, `the plan named a picture the layer does not list: ${pick.imageId}`);
        const bytes = imageBytes(size);
        if (this.heldBytes() + bytes > (frame.budgetBytes ?? CLOSE_UP_BUDGET_BYTES)) return false;
        const image = this.env.makeImage();
        const entry: Entry = {
            ...pick,
            floorKey: frame.floorKey,
            state: 'decoding',
            image,
            bytes,
            covering: false,
        };
        this.entries.set(keyOf(pick), entry);
        image.src = this.env.urlOf(pick.imageId, this.failed[pick.imageId]?.failures ?? 0);
        image.decode().then(
            () => this.decoded(entry),
            () => this.didNotCome(entry),
        );
        return true;
    }

    private current(entry: Entry): boolean {
        return !this.disposed && this.entries.get(keyOf(entry)) === entry;
    }

    private decoded(entry: Entry): void {
        if (!this.current(entry)) return;
        /* a size replacing one that already covers its room takes over at once: the flat drawing
         * stays cut and the picture shows without a fade, or the room would go flat and fade in */
        const takesOver = [...this.entries.values()].some(
            e => e !== entry && e.cell === entry.cell && e.state === 'drawn' && e.covering,
        );
        entry.state = 'drawn';
        entry.covering = takesOver || this.env.fadeMs <= 0;
        if (takesOver) entry.image.classList.add('is-swap');
        delete this.failed[entry.imageId];
        /* the flat drawing is cut when the fade has ended */
        this.after(takesOver ? 0 : this.env.fadeMs, () => {
            if (!this.current(entry)) return;
            entry.covering = true;
            this.onChange();
        });
        this.runOnLiveFrame();
        this.onChange();
    }

    /* Recovered: a picture that did not come leaves its room flat and is asked for again at
     * MAP-585's pace; nothing is said, a map is on the screen (MAP-617). */
    private didNotCome(entry: Entry): void {
        if (!this.current(entry)) return;
        this.release(entry);
        const failures = (this.failed[entry.imageId]?.failures ?? 0) + 1;
        this.failed[entry.imageId] = { failures, atMs: this.env.nowMs() };
        this.after(retryDelayMs(failures), () => this.retryDue(entry.imageId));
        this.runOnLiveFrame();
    }

    /* A timer may fire a little before `performance.now()` agrees it is due: the plan then holds
     * the picture back, so the timer is set again for the rest. */
    private retryDue(imageId: string): void {
        this.runOnLiveFrame();
        const failed = this.failed[imageId];
        if (!failed) return;
        const left = failed.atMs + retryDelayMs(failed.failures) - this.env.nowMs();
        if (left > 0) this.after(Math.ceil(left), () => this.retryDue(imageId));
    }

    private after(ms: number, run: () => void): void {
        if (ms <= 0) return;
        const handle = this.env.later(() => {
            this.timers.delete(handle);
            if (!this.disposed) run();
        }, ms);
        this.timers.add(handle);
    }
}
