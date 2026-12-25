export function stripUnseen(
    onlyGames: string | undefined,
    seen: Set<string>,
    wanted: string[],
): string[];
export function rebuildStripUnseen(onlyGames: string | undefined): string[];
