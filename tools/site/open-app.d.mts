/** What of a Playwright page these take. */
export interface StagePage {
    locator(selector: string): { waitFor(options: { timeout: number }): Promise<unknown> };
    evaluate<A, R>(fn: (arg: A) => R, arg: A): Promise<R>;
}
export function placeApp(
    page: StagePage,
    size: { width: number; height: number },
    timeout: number,
): Promise<void>;
export function sayingWhatShows<T>(
    page: Pick<StagePage, 'evaluate'>,
    what: string,
    wait: Promise<T>,
): Promise<T>;
