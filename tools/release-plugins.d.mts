import type { PluginLock } from './pin-plugin.mjs';

export interface Release {
    id: string;
    note: string;
}
/* whether a game's maps changed in this release (RELPLUG-03) */
export interface MapsDeclaration {
    id: string;
    game: string;
    changed: boolean;
}
export interface ReleaseArgs {
    releases: Release[];
    summary: string;
    trailers: string[];
    maps?: MapsDeclaration[];
    /* the demo on the pins and the pin commit's check on the gaming PC */
    remote?: boolean;
}
export interface RunResult {
    status: number | null;
    stdout: string;
    stderr: string;
}
export interface ReleaseDeps {
    run(cmd: string, args: string[], opts: { cwd: string }): RunResult;
    readFile(file: string): string;
    writeFile(file: string, text: string): void;
    sleep(ms: number): Promise<void>;
    now(): number;
    log(line: string): void;
    coreDir: string;
    reposDir: string;
    lock: PluginLock;
}
export const RELEASE_WAIT_MS: number;
export const POLL_MS: number;
export function parseArgs(argv: readonly string[]): ReleaseArgs;
export function checkReleaseIds(args: ReleaseArgs, lock: PluginLock): void;
export const VALIDATED_ENV: string;
export function nextPatch(version: string): string;
export function withVersion(text: string, from: string, to: string, file: string): string;
export function commitMessage(subject: string, trailers: readonly string[]): string;
export function findRepo(
    lock: PluginLock,
    id: string,
    reposDir: string,
): { slug: string; dir: string };
export const PIN_PATHS: string[];
export function pinsInProgress(statusText: string): string | null;
export function warnIfOutOfStep(
    repos: ReadonlyArray<{ dir: string }>,
    deps: { run: ReleaseDeps['run']; log: (line: string) => void; coreDir: string },
): void;
export function releasePlugins(
    args: ReleaseArgs,
    deps: ReleaseDeps,
): Promise<{ id: string; version: string }[]>;
export function waitForRelease(
    slug: string,
    tag: string,
    dir: string,
    deps: {
        must(what: string, cmd: string, args: string[], cwd?: string): string;
        sleep(ms: number): Promise<void>;
        now(): number;
    },
): Promise<string>;
export function withMapsSince(text: string, gameId: string, version: string, file: string): string;
export function checkSameMaps(text: string, gameId: string, file: string): void;
interface PluginManifestCopy {
    version: string;
    assets?: { sha256: string };
    wasm?: ReadonlyArray<{ file: string; sha256: string }>;
    games: ReadonlyArray<{ id: string }>;
}
export function mapsDeclarationProblem(args: {
    id: string;
    previous: PluginManifestCopy;
    next: PluginManifestCopy;
    declared: ReadonlyArray<{ game: string; changed: boolean }>;
}): string | null;
export function mainCheckout(dir: string, env?: NodeJS.ProcessEnv): string;
