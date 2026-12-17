export const LOCK: string;
export function unbuiltPins(repoRoot: string): string[];
export function endDemo(o: {
    root: string;
    outDir: string;
    failures: string[];
    onlyGames: string | undefined;
}): void;
export function writeDemoStamp(repoRoot: string): string | null;
export function undemoedReason(repoRoot: string, lockText: string): string | null;
export function checkStaged(repoRoot: string): string | null;
