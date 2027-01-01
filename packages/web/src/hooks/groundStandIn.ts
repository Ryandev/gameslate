/*
 * The ground's stand-in, painted all the time at a small fixed size and shown while a zoom is under
 * way (MAP-564 to MAP-569). A pinch sets the map's real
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

/** Where the DOM is told what to show: the viewport element's style and class. */
export interface StandInTarget {
    style: { setProperty(name: string, value: string): void };
    classList: { toggle(name: string, on: boolean): void };
}

/** The most device pixels the stand-in's layer may hold (each 4 bytes drawn): 25 million, some
 * 100 MB (MAP-569). */
export const STAND_IN_MAX_LAYER_PIXELS = 25_000_000;

/** The zoom the stand-in is laid out at, when the budget allows: twice the whole map, so a pinch
 * to 2x is as sharp as it was and no softer than that to 8x. */
export const STAND_IN_LAYOUT_ZOOM = 2;

/**
 * The zoom the stand-in is laid out at, once, whatever the camera does: 2, or the whole map (1)
 * where 2 would pass the budget (map size times zoom, squared, times the screen's pixel ratio
 * squared). 0 where not even the whole map fits: then there is no stand-in. It changes only with
 * the map's size or the screen's, never in a pinch, so the layer stays painted (MAP-564).
 */
export function standInLayoutZoom(
    map: { vpW: number; vpH: number },
    pixelRatio: number,
    budget = STAND_IN_MAX_LAYER_PIXELS,
): number {
    const at = (zoom: number) => map.vpW * map.vpH * zoom * zoom * pixelRatio * pixelRatio;
    if (at(STAND_IN_LAYOUT_ZOOM) <= budget) return STAND_IN_LAYOUT_ZOOM;
    return at(1) <= budget ? 1 : 0;
}

export interface StandInEnv {
    /** resolves when the ground is drawn sharp at what is laid out now */
    sharp: () => Promise<void>;
    /** the map's size at zoom 1 */
    size: () => { vpW: number; vpH: number };
    /** the screen's device pixels to a CSS pixel */
    pixelRatio?: () => number;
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
    private disposed = false;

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

    /** The map is shown (again, as React may run an effect twice). */
    start(): void {
        this.disposed = false;
    }

    /** The map is gone: no timer runs, and a picture drawn after changes nothing. */
    dispose(): void {
        this.disposed = true;
        if (this.timer !== null) this.env.cancel(this.timer);
        this.timer = null;
    }

    private async settle(vp: StandInTarget, zoom: number): Promise<void> {
        this.timer = null;
        await this.env.sharp();
        if (this.disposed) return;
        this.state = standInStep(this.state, { kind: 'sharp', zoom });
        this.paint(vp);
    }

    /* The layout size and the stretch are set on every frame; only `is-zooming` (the stand-in's
     * opacity) comes and goes, so the layer is painted all the time and a pinch moves its transform. */
    private paint(vp: StandInTarget): void {
        const s = this.state;
        const map = this.env.size();
        const laidOut = standInLayoutZoom(map, this.env.pixelRatio?.() ?? 1);
        const shown = standInShown(s) && laidOut > 0;
        if (laidOut > 0) {
            vp.style.setProperty('--standin-w', `${(map.vpW * laidOut).toFixed(1)}px`);
            vp.style.setProperty('--standin-h', `${(map.vpH * laidOut).toFixed(1)}px`);
            vp.style.setProperty('--standin-k', (s.live / laidOut).toFixed(4));
        }
        if (shown !== this.lastShown) vp.classList.toggle('is-zooming', shown);
        this.lastShown = shown;
    }
}

/** The real picture's images: its `<img>`, or the `<image>` inside its SVG, never the stand-in's. */
function realPictures(vp: Element): Element[] {
    return [...vp.querySelectorAll('.map-ground > :not(.map-standin)')].flatMap((el): Element[] =>
        el instanceof HTMLImageElement ? [el] : [...el.querySelectorAll('image')],
    );
}

/** One picture decoded: an `<img>` itself, an SVG `<image>` through a copy of the same address. */
function decoded(el: Element): Promise<void> {
    const img = el instanceof HTMLImageElement ? el : new Image();
    if (!(el instanceof HTMLImageElement)) img.src = el.getAttribute('href') ?? '';
    return typeof img.decode === 'function'
        ? img.decode().catch(() => undefined)
        : Promise.resolve();
}

/** The ground drawn: the real picture's images complete and decoded, two frames on. */
export async function groundDrawn(vp: Element | null): Promise<void> {
    if (vp) await Promise.all(realPictures(vp).map(decoded));
    await new Promise<void>(resolve =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
}
