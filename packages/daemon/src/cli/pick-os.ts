import { startGivenOs, startOs, type Os } from '@mabelguide/sources';
import { besideBundle } from '../attach/own-readers.js';

/* the OS, picked once: only the demo's entry gives one (OSPROC-14); Windows binds koffi.node on first use */
export function pickOs(given: Os | undefined): void {
    if (given) startGivenOs(given);
    else startOs({ koffiPath: besideBundle('koffi.node') });
}
