interface Box {
    left: number;
    top: number;
    right: number;
    bottom: number;
}
export function roomProblems(seen: {
    stage: Box;
    map: Box;
    controls: ReadonlyArray<Box & { atTop: boolean; name: string }>;
}): string[];
