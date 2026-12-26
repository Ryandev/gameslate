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
    faded: { fg: string; bg: string | string[] } | null;
    lit?: { fg: string; bg: string | string[] } | null;
    letters?: { what: string; fg: string; bg: string }[];
    lineInk?: { line: string; halo: string; body: string } | null;
    inks?: { what: string; fg: string; bg: string | string[] }[];
}): string[];
export function padUnseen(
    onlyGames: string | undefined,
    seen: ReadonlySet<string>,
    wanted: readonly string[],
): string[];
export function padSeenNote(
    onlyGames: string | undefined,
    seen: ReadonlySet<string>,
    wanted: readonly string[],
): string;
export const PAD_DEMO_GAMES: string[];
export function padMissed(onlyGames: string | undefined): string[];
export function measurePad(index: number): unknown;
export function measurePadInks(index: number): unknown;
export function measureWholePad(page: unknown, index: number): Promise<unknown>;
