export const BUILD_AND_DEMO: readonly string[];
export const FETCH_TIMEOUT_MS: number;
export const LOCK_FILE: 'plugins.lock.json';
export const PRESETS_DIR_ENV: 'MABEL_PRESETS_DIR';
export const BROWSERS_VERSION_FILE: string;
export const DEMO_STAMP: string;
export const INSTALLED_FILE: string;
export interface InstalledBuild {
    id: string;
    version: string;
}
export function readInstalledBuilds(runDir: string): InstalledBuild[];
export const SHOTS_DIR: string;
export const SHOT_NAME: RegExp;
export const MAX_SHOT_BYTES: number;
export const MAX_SHOTS_BYTES: number;
export function sha256(bytes: string | Buffer): string;
export interface Pin {
    id: string;
    version: string;
    url: string;
    sha256: string;
}
export function parseLock(text: string): Pin[];
export function lockedVersion(lockText: string, name: string): string | undefined;
export function readPlainFile(file: string, maxBytes: number): Buffer | undefined;
export function guardForwarded(
    layout: import('./remote-check-runner.mjs').RunnerLayout,
    runId: string,
): void;
export function guardPlaywright(
    layout: import('./remote-check-runner.mjs').RunnerLayout,
    yarnLock: string,
): void;
export function stagePresets(o: {
    lockText: string;
    cacheDir: string;
    into: string;
    fetchBytes(url: string): Promise<Buffer>;
    say(line: string): void;
}): Promise<Pin[]>;
export function fetchRelease(url: string): Promise<Buffer>;
export function collectShots(
    runDir: string,
    outDir: string,
    limits?: { each: number; total: number },
): { copied: number; skipped: number };
export const PROGRESS_FILE: '.cache/demo-progress.json';
export function readProgress(
    runDir: string,
): import('./remote-check-resume.mjs').Progress | undefined;
export function readDemoStamp(runDir: string): string | undefined;
type Step = (
    command: readonly string[],
    options?: { network?: boolean },
) => Promise<import('./remote-check-group.mjs').GroupRun>;
export function runDemo(
    layout: import('./remote-check-runner.mjs').RunnerLayout,
    args: import('./remote-check-runner.mjs').RunArgs,
    io: {
        say(line: string): void;
        abandoned(): boolean;
        reset(): string | undefined;
        step: Step;
        again(
            step: Step,
            io: { say(line: string): void },
            command: readonly string[],
        ): Promise<import('./remote-check-group.mjs').GroupRun[]>;
        fetchBytes?(url: string): Promise<Buffer>;
    },
): Promise<{
    status: number;
    attempts: import('./remote-check-group.mjs').GroupRun[];
    demo?: string;
    shots?: number;
    builds?: InstalledBuild[];
    progress?: import('./remote-check-resume.mjs').Progress;
}>;
export function firstLine(stream: NodeJS.ReadableStream): Promise<string>;
export function sendShots(
    layout: import('./remote-check-runner.mjs').RunnerLayout,
    runId: string,
): void;
export function parseWsPath(line: string): { wsPath: string } | string;
export function readDemoInput(
    job: 'demo' | 'demo-local',
    stdin: NodeJS.ReadableStream,
): Promise<
    { wsPath: string; plugins?: import('./remote-check-plugins.mjs').SentPlugin[] } | string
>;
export const DEMO_JOBS: readonly string[];
export function isDemo(args: { job: string }): boolean;
