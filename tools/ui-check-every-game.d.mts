import type { ListedProblem } from './demo-open-daemon.mjs';

export interface OpenedPlugin {
    id: string;
    version: string;
    games: Array<{ id: string }>;
}
export const OPEN_ENV: string;
export const TWICE: string;
export function pluginsToOpen(
    root: string,
    options?: {
        env?: Record<string, string | undefined>;
        git?: (args: string[]) => string;
        say?: (line: string) => void;
    },
): OpenedPlugin[];
export function readPage(): { words: string; pictures: number };
export function openEveryFold(rounds: number): Promise<{ closed: string[]; bare: string[] }>;
export interface OfferedTabs {
    must: string[];
    may: string[];
}
export function offeredTabs(pack: unknown): OfferedTabs;
export function tabsProblem(tabs: string[], offered: OfferedTabs): string;
/** `tools`: the demo's own (`ui-check-demo.mjs`), used only as a part runs. */
export function gameParts(
    plugins: OpenedPlugin[],
    tools: object,
): Array<{ name: string; run: () => Promise<void> }>;
export function openedLines(
    plugins: OpenedPlugin[],
    reached: ReadonlySet<string>,
    again: ReadonlySet<string>,
): { lines: string[]; failures: string[] };
export function faultsIn(
    game: string,
    problems: ListedProblem[],
    toldOf: Set<number>,
): { late: ListedProblem[]; lacking: ListedProblem[]; faults: ListedProblem[] };
