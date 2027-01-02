export declare const FLOOR_NAME: string;
/** Picks the made-up rooms' floor, from its buttons or the dropdown they become (MAP-16, MAP-620). */
export declare function pickCloseRooms(
    page: { locator: (css: string, options?: { hasText: string }) => unknown },
    waitMs: number,
    now?: () => number,
): Promise<void>;
/** The name of the floor the Map shows; '' when its floors aren't drawn. */
export declare function floorShown(page: unknown): Promise<string>;
/** Fails when the floor shown is no longer the one picked. */
export declare function judgeFloorKept(
    at: string,
    shown: string,
    expect: (ok: boolean, msg: string) => void,
): void;
/** Fails for each part of a run, zoomed and in Outline, that wasn't on the floor picked. */
export declare function judgeRunFloors(
    at: string,
    floors: { floorKept: string; floorInOutline: string },
    expect: (ok: boolean, msg: string) => void,
): void;
