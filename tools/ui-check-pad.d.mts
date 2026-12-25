interface Box {
    x: number;
    y: number;
    w: number;
    h: number;
}
export function padPageProblems(m: {
    drawing: Box;
    labels: Box[];
    rows: Box[];
    taps: Box[];
    labelBoxes: { key: string; box: Box }[];
    lines: { key: string; points: number[][] }[];
    text: number[];
    buttons?: { key: string; box: Box }[];
    faded: { fg: string; bg: string } | null;
    lit?: { fg: string; bg: string } | null;
}): string[];
export function padUnseen(
    onlyGames: string | undefined,
    seen: ReadonlySet<string>,
    wanted: readonly string[],
): string[];
export const PAD_DEMO_GAMES: string[];
export function padMissed(onlyGames: string | undefined): string[];
