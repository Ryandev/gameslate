export const LOCK: string;
export const INSTALLED: string;
export const MANIFEST_COPIES: string;
export function unmatchedManifests(
    lockText: string,
    showStaged: (file: string) => string | undefined,
): string[];
export function clearInstalled(repoRoot: string): void;
export function recordInstalled(
    repoRoot: string,
    lock: { plugins: { id: string; sha256: string }[] },
    localIds: string[],
    localVersions?: Record<string, string>,
): void;
export function unbuiltPins(repoRoot: string): string[];
export function notBuiltHere(repoRoot: string, only?: string): string | undefined;
export function endDemo(o: {
    root: string;
    outDir: string;
    failures: string[];
    onlyGames: string | undefined;
}): void;
export function writeDemoStamp(repoRoot: string): string | null;
export function writeRemoteDemoStamp(repoRoot: string, lockHash: string): void;
export function undemoedReason(repoRoot: string, lockText: string): string | null;
export function checkStaged(repoRoot: string, env?: NodeJS.ProcessEnv): string | null;
