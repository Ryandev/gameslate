export declare const FLOOR_NAME: string;
/** Picks the made-up rooms' floor, from its buttons or the dropdown they become (MAP-16, MAP-620). */
export declare function pickCloseRooms(
    page: { locator: (css: string, options?: { hasText: string }) => unknown },
    waitMs: number,
    now?: () => number,
): Promise<void>;
