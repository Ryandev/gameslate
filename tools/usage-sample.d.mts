export interface UsageSample {
    atMs: number;
    cpuTicks: number;
    rssKb: number;
}
export interface UsageSummary {
    samples: number;
    intervalSeconds: number;
    meanCpuCores: number;
    peakCpuCores: number;
    meanRssMb: number;
    peakRssMb: number;
}
export function parseProcStat(text: string): number;
export function parseProcStatusRssKb(text: string): number;
export function summariseUsage(samples: UsageSample[], ticksPerSecond: number): UsageSummary;
export function formatUsage(summary: UsageSummary, pid: number, date: string): string;
