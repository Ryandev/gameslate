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
    faded: { fg: string; bg: string } | null;
}): string[];
