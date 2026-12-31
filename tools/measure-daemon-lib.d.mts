export interface Sample {
    label: string;
    atS: number;
    psRssKb: number;
    psCpuS?: number;
    memory: {
        rss: number;
        heapTotal: number;
        heapUsed: number;
        external: number;
        arrayBuffers: number;
    };
    cpu: { user: number; system: number };
    ownKb: number | null;
    spaces?: { name: string; size: number; used: number }[];
}

export function parseSmapsRollup(text: string): {
    rssKb: number;
    pssKb: number;
    privateCleanKb: number;
    privateDirtyKb: number;
    ownKb: number;
};
export function nodeArgsLine(args: readonly string[]): string;
export function heapSpaceTable(samples: readonly Sample[]): string;

export function parseCpuTime(text: string): number;
export function parsePsLine(text: string): { rssKb: number; vszKb: number; cpuS: number };
export function summaryTable(samples: readonly Sample[]): string;
export function growth(samples: readonly Sample[]): {
    firstRssMb: number;
    lastRssMb: number;
    deltaMb: number;
    perHourMb: number | null;
};
export function measuredEnv(
    callers: Record<string, string | undefined>,
    home: string,
    own: Record<string, string>,
): Record<string, string | undefined>;
