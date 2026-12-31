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
}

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
