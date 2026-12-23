export interface GitResult {
    status: number;
    stdout: string;
}
export interface PublishResult {
    status: number;
    stdout: string;
    stderr: string;
}
export interface PublishDeps {
    readFile(file: string): string;
    git(args: string[]): GitResult;
    publish(env: Record<string, string>): PublishResult;
    statusOf(url: string): Promise<number>;
    gitHeadOf(url: string): Promise<string | undefined>;
    removeBuildOutput(): void;
    sleep(ms: number): Promise<void>;
    now(): number;
    log(line: string): void;
    registry: string;
    sdkDir: string;
    envFile: string;
}
export const REGISTRY_URL: string;
export const PACKAGE_NAME: string;
export const TOKEN_VARIABLE: string;
export const ENV_FILE: string;
export const REGISTRY_WAIT_MS: number;
export const POLL_MS: number;
export const STAGED_MESSAGE: string;
export const TAG_MESSAGE_PREFIX: string;
export function sdkVersionIn(source: string): string | undefined;
export function versionUrl(registry: string, version: string): string;
export function redact(text: string, secret: string): string;
export function readToken(envText: string, file: string): string;
export function preflightProblem(state: {
    packageVersion: string;
    sdkVersion: string | undefined;
    dirty: boolean;
    onMain: boolean;
    tagExists: boolean;
    tag: string;
}): string | undefined;
export function waitForVersion(
    url: string,
    deps: Pick<PublishDeps, 'statusOf' | 'sleep' | 'now' | 'log'>,
    waitMs?: number,
): Promise<true>;
export function publishSdk(deps: PublishDeps): Promise<string>;
export function realDeps(root: string, registry?: string): PublishDeps;
