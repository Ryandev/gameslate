export const STANDALONE_CHECKS: string[];
export function runsItself(source: string): boolean;
export const STANDALONE_TIMEOUT_MS: number;
export function standaloneFailures(
    env?: Record<string, string | undefined>,
    run?: () => string[],
): string[];
export function runStandaloneChecks(
    checks?: string[],
    options?: { dir?: string; timeoutMs?: number },
): string[];
