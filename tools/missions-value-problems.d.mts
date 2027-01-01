interface Box {
    left: number;
    right: number;
    top: number;
    bottom: number;
}

export interface DrawnList {
    title: { box: Box; lines: number; past: number } | undefined;
    line: Box | null;
    rows: { opacity: string; marks: number }[];
}

export function measureLists(): { lists: DrawnList[] };
export function valueProblems(
    measured: { lists: DrawnList[]; overflowX: number },
    wide: boolean,
): string[];
