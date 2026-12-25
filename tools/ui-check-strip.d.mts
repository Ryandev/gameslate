export function stripUnseen(
    onlyGames: string | undefined,
    seen: Set<string>,
    wanted: string[],
): string[];
export function rebuildStripUnseen(onlyGames: string | undefined): string[];
export function stripCovers(
    strip: Box,
    main: Box | null,
    controls: { name: string; rect: Box; inMain: boolean }[],
): string[];
interface Box {
    left: number;
    right: number;
    top: number;
    bottom: number;
}
