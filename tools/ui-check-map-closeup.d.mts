export interface CloseUpRun {
    requests: string[];
    requestsBeforeZoom: number;
    drawnAtZoom: string[];
    drawnFar: string[];
    neither: string[];
    maxBytes: number;
    ringed: string[];
    ringBytesMax: number;
    droppedMs: number | null;
    outline: { drawn: number; requests: number };
}
export const SIZES: Array<[string, { width: number; height: number }]>;
export const CLOSEUP_GAME: string;
export const BUDGET_BYTES: number;
export const DROP_WITHIN_MS: number;
export function roomOfPicture(id: string): string;
export function judgeCloseUp(
    at: string,
    run: CloseUpRun,
    expect: (ok: boolean, message: string) => void,
): void;
export function judgeControl(
    at: string,
    requests: string[],
    expect: (ok: boolean, message: string) => void,
): void;
export function mapCloseUpUnreached(onlyGames?: string, reached?: Set<string>): string[];
export function checkMapCloseUp(where: Record<string, unknown>): Promise<void>;
