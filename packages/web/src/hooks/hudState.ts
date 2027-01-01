export interface HudState {
    zoomPct: number;
    follow: boolean;
    /** moved from the middle of its room: Reset view is offered at the opening zoom too */
    offMiddle: boolean;
    /** the level of the zoom button the view is at, counted from 0 (MAP-43) */
    step: number;
}

/** Before the Map is measured. */
export const FIRST_HUD: HudState = {
    zoomPct: 100,
    follow: false,
    offMiddle: false,
    step: 0,
};

/** Whether two readings say the same, so nothing is drawn again for it. */
export const sameHud = (a: HudState, b: HudState): boolean =>
    a.zoomPct === b.zoomPct &&
    a.follow === b.follow &&
    a.offMiddle === b.offMiddle &&
    a.step === b.step;
