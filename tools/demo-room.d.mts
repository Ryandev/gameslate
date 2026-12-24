export const DEFAULT_TIMEOUT_MS: number;
export function withRoom<B extends { newContext: (opts?: never) => Promise<unknown> }>(
    browser: B,
): B;
