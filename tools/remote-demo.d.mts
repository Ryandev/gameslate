import type { SentPlugin } from './remote-check-plugins.mjs';

export type Ran = { status: number; stdout: string; why: string };
export type DemoResult = { passed: true } | { passed: false; reason: string };
export const LOCK: 'plugins.lock.json';
export function forwardOptions(remoteSocket: string, localSocket: string): string[];
export function configForwards(sshG: string): string[];
export const DEMO_WAIT_MS: number;
export function workingTree(
    git: (args: readonly string[], env?: Record<string, string>) => Ran,
    tmpDir: string,
): { tree: string; head: string; why?: undefined } | { why: string; tree?: undefined };
export function keepShots(fromDir: string, outDir: string): { copied: number; skipped: number };
export interface RemoteDemoDeps {
    git: (args: readonly string[], env?: Record<string, string>) => Ran;
    ssh: (
        args: readonly string[],
        options: { stream: boolean; input?: string; options?: readonly string[] },
    ) => Ran;
    secretScan(range: string): Ran;
    pushUrl: string;
    repo: string;
    runId: string;
    guard(runId: string): { done(): void };
    token: string;
    nextRun(): { runId: string; token: string };
    sleep(ms: number): Promise<unknown>;
    now?: () => number;
    serveWebkit(token: string): Promise<{ socket: string; close(): void }>;
    sshConfig(): string;
    playwright: string;
    fetchShots(runId: string, outDir: string): number;
    writeStamp(lockHash: string): void;
    localPlugins: readonly string[];
    scanPlugins(plugins: readonly SentPlugin[]): Ran;
    tmpDir: string;
    outDir: string;
    log(line: string): void;
    fallback(): DemoResult | Promise<DemoResult>;
}
export function remoteDemo(deps: RemoteDemoDeps): Promise<DemoResult>;
export function scanPlugins(patterns: string): (plugins: readonly SentPlugin[]) => Ran;
export function remoteDemoFromEnv(o: {
    root: string;
    outDir: string;
    fallback(): DemoResult | Promise<DemoResult>;
    writeStamp(lockHash: string): void;
    localPlugins: readonly string[];
}): Promise<DemoResult>;
