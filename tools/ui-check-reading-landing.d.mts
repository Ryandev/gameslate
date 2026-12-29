/** What `measureLanding` reads in the page. */
export interface Landing {
    rowFound: boolean;
    rowTop: number | null;
    rowBottom: number | null;
    viewportHeight: number;
    scrollTop: number | null;
    scrollHeight: number | null;
    clientHeight: number | null;
    reportOpen: boolean;
    marked: boolean;
    focused: boolean;
    onScreen: boolean;
    waitedMs: number;
}

export const SETTLE_LIMIT_MS: number;
export const LANDING_WAIT_MS: number;
export function measureLanding(arg: { id: number; waitMs: number }): Promise<Landing>;
export function landed(m: Landing): boolean;
export function describeLanding(m: Landing, limitMs?: number): string;
