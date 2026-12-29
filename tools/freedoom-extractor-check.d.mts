export const EXTRACTOR_PLUGIN: string;
export const EXTRACTOR_TESTS: string[];
export const EXTRACTOR_FILTER: string;
export const REQUIRE_ENV: string;
export const BUILD_VERSION_ENV: string;
export type ExtractorCheckResult = { passed: true } | { passed: false; reason: string };
export function freedoomExtractorCheck(
    root: string,
    env?: Record<string, string | undefined>,
    inject?: {
        fetchWad?: (root: string, env: Record<string, string | undefined>) => Promise<string>;
        run?: (
            command: string,
            args: string[],
            options: { env: Record<string, string | undefined> },
        ) => { status: number | null; signal?: string | null };
    },
): Promise<ExtractorCheckResult>;
export function gateDemo(
    env: Record<string, string | undefined>,
    check: () => Promise<ExtractorCheckResult>,
    exit?: (code: number) => void,
): Promise<boolean>;
