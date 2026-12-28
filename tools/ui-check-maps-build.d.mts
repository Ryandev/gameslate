export function mapsBuildUnreached(onlyGames: string | undefined): string[];
export function checkGamePageMaps(
    page: unknown,
    game: string,
    expect: (game: string, ok: boolean, what: string) => void,
    outDir: string,
): Promise<void>;
export function checkMapsBuild(
    page: unknown,
    game: string,
    expect: (game: string, ok: boolean, what: string) => void,
    outDir: string,
): Promise<void>;
