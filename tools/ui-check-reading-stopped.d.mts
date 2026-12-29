export function pagesOnceAll(
    page: {
        locator(selector: string): { evaluateAll(fn: unknown): Promise<string[]> };
        waitForTimeout(ms: number): Promise<void>;
    },
    want: readonly string[],
    limitMs?: number,
): Promise<{ ids: string[]; all: boolean }>;
export function checkReadingStopped(where: Record<string, unknown>): Promise<void>;
