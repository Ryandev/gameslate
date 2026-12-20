export const REMOVE_TRIES: number;
export const REMOVE_DELAY_MS: number;
export function removeDir(
    dir: string,
    opts?: {
        rm?: (dir: string, opts: { recursive: boolean; force: boolean }) => void;
        wait?: (ms: number) => void;
    },
): void;
