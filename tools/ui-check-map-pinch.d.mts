export interface GroundSample {
    picture: boolean;
    zoom: number;
    standIn: boolean;
    standPainted: boolean;
    standLayout: number[] | null;
    sharpDrawn: boolean;
    isolated: boolean;
    linesBeforePicture: boolean;
    flat: number;
}
export const SIZES: Array<[string, { width: number; height: number }]>;
export const FLAT_SHARE: number;
export function judgePinch(
    at: string,
    samples: { rest: GroundSample; frames: GroundSample[]; after: GroundSample },
    expect: (ok: boolean, message: string) => void,
): void;
export function checkMapPinch(where: Record<string, unknown>): Promise<void>;
export function pinchReached(
    rest: GroundSample | null | undefined,
    frames: GroundSample[],
): boolean;
export function mapPinchUnreached(onlyGames?: string, reached?: Set<string>): string[];
export function flatShare(
    page: { evaluate: (fn: unknown, arg?: unknown) => Promise<unknown> },
    png: Buffer,
): Promise<number>;
export function hideOverMap(): null;
export function showOverMap(): null;
export function withOverMapHidden<T>(
    page: { evaluate: (fn: unknown, arg?: unknown) => Promise<unknown> },
    work: () => Promise<T>,
): Promise<T>;
export function sample(page: {
    evaluate: (fn: unknown, arg?: unknown) => Promise<unknown>;
    screenshot: (o: unknown) => Promise<Buffer>;
}): Promise<GroundSample | null>;
export function asSeenInPage(
    frame: GroundSample | null,
    seen: Pick<GroundSample, 'zoom' | 'standIn'> | null | undefined,
): GroundSample | null;
