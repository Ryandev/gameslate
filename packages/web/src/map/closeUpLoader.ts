import { retryDelayMs } from '../session/retryDelay.js';
import {
    closeUpPlan,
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
    drawnAtMs: number;
}

const keyOf = (pick: CloseUpPick): string => `${pick.cell}\n${pick.imageId}`;

export class CloseUpLoader {
    private readonly entries = new Map<string, Entry>();
    private readonly failed: Record<string, { failures: number; atMs: number }> = {};
    private readonly timers = new Set<unknown>();
    private frame: CloseUpFrame | null = null;
    private drawList: readonly CloseUpPick[] = [];
    private wasActive = false;
    private disposed = false;

    constructor(
        private readonly env: CloseUpEnv,
        private readonly onChange: () => void,
    ) {}

    /** The Map as it is now; `null`: nothing here has close pictures, so none is held. */
    update(frame: CloseUpFrame | null): void {
        this.frame = frame;
        this.run();
    }

    /** The decoded pictures the plan says to draw. */
    pictures(): CloseUpPicture[] {
        const now = this.env.nowMs();
        return this.drawList.flatMap(pick => {
            const entry = this.entries.get(keyOf(pick));
            if (!entry || entry.state !== 'drawn') return [];
            const covering = now - entry.drawnAtMs >= this.env.fadeMs;
            return [{ cell: pick.cell, imageId: pick.imageId, image: entry.image, covering }];
        });
    }

    /** The Map is gone: everything is let go, no timer is left and nobody is told after. */
    dispose(): void {
        this.disposed = true;
        for (const entry of [...this.entries.values()]) this.release(entry);
        for (const handle of this.timers) this.env.cancel(handle);
        this.timers.clear();
        this.drawList = [];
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
        for (const pick of plan.load) if (frame) this.start(pick, frame.floorKey);
        changed = changed || plan.load.length > 0;
        if (changed) this.onChange();
    }

    private release(entry: Entry): void {
        this.entries.delete(keyOf(entry));
        entry.image.src = '';
        entry.image.removeAttribute('src');
        entry.image.remove();
    }

    private start(pick: CloseUpPick, floorKey: string): void {
        const image = this.env.makeImage();
        const entry: Entry = { ...pick, floorKey, state: 'decoding', image, drawnAtMs: 0 };
        this.entries.set(keyOf(pick), entry);
        image.src = this.env.urlOf(pick.imageId, this.failed[pick.imageId]?.failures ?? 0);
        image.decode().then(
            () => this.decoded(entry),
            () => this.didNotCome(entry),
        );
    }

    private current(entry: Entry): boolean {
        return !this.disposed && this.entries.get(keyOf(entry)) === entry;
    }

    private decoded(entry: Entry): void {
        if (!this.current(entry)) return;
        entry.state = 'drawn';
        entry.drawnAtMs = this.env.nowMs();
        delete this.failed[entry.imageId];
        /* the flat drawing is cut when the fade has ended */
        this.after(this.env.fadeMs, () => this.onChange());
        this.run();
        this.onChange();
    }

    /* Recovered: a picture that did not come leaves its room flat and is asked for again at
     * MAP-585's pace; nothing is said, a map is on the screen (MAP-617). */
    private didNotCome(entry: Entry): void {
        if (!this.current(entry)) return;
        this.release(entry);
        const failures = (this.failed[entry.imageId]?.failures ?? 0) + 1;
        this.failed[entry.imageId] = { failures, atMs: this.env.nowMs() };
        this.after(retryDelayMs(failures), () => this.run());
        this.run();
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
