/**
 * How far along the map build looks, as a fraction below 1. The Worker reports no stages (it
 * runs the plugin's asset code in one call), so this is an estimate: it eases towards 95% over
 * the usual time and never reaches the end before the build is done (DEMO-29).
 */
export const USUAL_BUILD_S = 60;
export const PROGRESS_CEILING = 0.95;

export function buildProgress(seconds: number): number {
    const t = Math.max(0, seconds) / USUAL_BUILD_S;
    /* 1 - e^(-3t): about 95% of the ceiling at the usual time, then ever slower */
    return PROGRESS_CEILING * (1 - Math.exp(-3 * t));
}

/** Past the usual time the page says so, rather than sit at the same number. */
export const takingLonger = (seconds: number): boolean => seconds > USUAL_BUILD_S;
