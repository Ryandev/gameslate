/*
 * The ground's stand-in while a zoom is under way (MAP-564 to MAP-569). A pinch sets the map's real
 * size every frame, so a phone's browser may throw the drawn picture away and tile the big one in
 * with nothing meanwhile. The picture drawn before the zoom is kept underneath, stretched and soft,
 * and goes once the sharp one is drawn at the new size. This is the decision, with no DOM.
 */

/** What is shown: the zoom the sharp picture was last seen drawn at, and where the camera is now. */
export interface StandInState {
    settled: number;
    live: number;
}

export type StandInEvent =
    | { kind: 'zoom'; zoom: number }
    /** the sharp picture is drawn at this zoom (loaded, decoded, laid out) */
    | { kind: 'sharp'; zoom: number };

export const initialStandIn = (zoom = 1): StandInState => ({ settled: zoom, live: zoom });

export function standInStep(state: StandInState, event: StandInEvent): StandInState {
    if (event.kind === 'zoom') return { ...state, live: event.zoom };
    /* a sharp picture for a zoom the camera has left is stale: the next one is awaited */
    return event.zoom === state.live ? { settled: event.zoom, live: state.live } : state;
}

/** Whether the stand-in is shown: the camera is at another zoom than the sharp picture was drawn at. */
export const standInShown = (s: StandInState): boolean => s.settled !== s.live;

/** How far the stand-in is stretched: the live zoom over the one it was drawn at. */
export const standInScale = (s: StandInState): number => s.live / s.settled;

/** Where the DOM is told what to show: the viewport element's style and class. */
export interface StandInTarget {
    style: { setProperty(name: string, value: string): void };
    classList: { toggle(name: string, on: boolean): void };
}

export interface StandInEnv {
    /** resolves when the ground is drawn sharp at what is laid out now */
    sharp: () => Promise<void>;
    /** the map's size at zoom 1 */
    size: () => { vpW: number; vpH: number };
    /** a quiet moment: no new zoom for this long */
    later: (run: () => void, ms: number) => unknown;
    cancel: (handle: unknown) => void;
}

/** A moment with no new zoom, before the sharp picture is looked for. */
export const STAND_IN_QUIET_MS = 120;

/** Keeps the stand-in's variables and class on the viewport as the camera's zoom changes. */
export class GroundStandIn {
    state: StandInState;
    private timer: unknown = null;
    private lastShown = false;

    constructor(
        private readonly env: StandInEnv,
        zoom = 1,
    ) {
        this.state = initialStandIn(zoom);
    }

    /** The camera is at this zoom: show the stand-in if the sharp picture was drawn at another. */
    note(vp: StandInTarget, zoom: number): void {
        if (zoom !== this.state.live) {
            this.state = standInStep(this.state, { kind: 'zoom', zoom });
            if (this.timer !== null) this.env.cancel(this.timer);
            this.timer = this.env.later(() => {
                /* settle() cannot reject: a failed decode is caught in groundDrawn */
                void this.settle(vp, zoom);
            }, STAND_IN_QUIET_MS);
        }
        this.paint(vp);
    }

    private async settle(vp: StandInTarget, zoom: number): Promise<void> {
        this.timer = null;
        await this.env.sharp();
        this.state = standInStep(this.state, { kind: 'sharp', zoom });
        this.paint(vp);
    }

    private paint(vp: StandInTarget): void {
        const s = this.state;
        const shown = standInShown(s);
        if (shown) {
            const { vpW, vpH } = this.env.size();
            vp.style.setProperty('--standin-w', `${(vpW * s.settled).toFixed(1)}px`);
            vp.style.setProperty('--standin-h', `${(vpH * s.settled).toFixed(1)}px`);
            vp.style.setProperty('--standin-k', standInScale(s).toFixed(4));
        }
        if (shown !== this.lastShown) vp.classList.toggle('is-zooming', shown);
        this.lastShown = shown;
    }
}

/** The ground drawn: every picture in the viewport complete and decoded, two frames on. */
export async function groundDrawn(vp: Element | null): Promise<void> {
    const imgs = vp ? [...vp.querySelectorAll('img.map-img')] : [];
    const decoding: Array<Promise<void>> = [];
    for (const img of imgs)
        if (img instanceof HTMLImageElement && typeof img.decode === 'function')
            decoding.push(img.decode().catch(() => undefined));
    await Promise.all(decoding);
    await new Promise<void>(resolve =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
}
