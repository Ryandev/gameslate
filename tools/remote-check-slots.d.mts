import type { Marker, Markers } from './wait-for-quiet.mjs';

export const MAX_SLOTS: number;
export const SLOT_POLL_MS: number;
interface SlotStore {
    markers: Markers;
    isLive(marker: Marker): boolean;
}
export function liveSlots(store: SlotStore): Marker[];
export function claimSlot(
    self: Marker,
    deps: SlotStore & {
        wallClock(): number;
        sleep(ms: number): Promise<void>;
        log(line: string): void;
        stopped(): boolean;
    },
    limit?: () => number,
): Promise<boolean>;
export const HEADLESS_SLOTS: number;
export function slotLimit(headlessRunning: boolean): number;
