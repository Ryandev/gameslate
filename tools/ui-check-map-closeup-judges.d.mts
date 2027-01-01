type Expect = (ok: boolean, message: string) => void;
export interface CloseUpAsk {
    id: string;
    /** the camera's zoom as a multiple of the whole map, when the page made the ask */
    zoom: number;
    zooming: boolean;
}
export function isRetryUrl(url: string): boolean;
export function judgeAsks(at: string, asks: CloseUpAsk[], from: number, expect: Expect): void;
export function judgeNothingHeld(at: string, when: string, held: string[], expect: Expect): void;
export function judgeLostRequest(
    at: string,
    run: {
        aborted: number;
        urls: string[];
        picture: string;
        drawn: boolean;
        neither: string[];
    },
    expect: Expect,
): void;
