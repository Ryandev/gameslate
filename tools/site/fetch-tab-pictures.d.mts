export const REPOSITORY: string;
export const COMMIT: string;
export const SHA256: Readonly<Record<string, string>>;
export function pictureUrl(name: string): string;
export function fetchTabPictures(
    folder: string,
    fetchFile?: (url: string, init?: RequestInit) => Promise<Response>,
): Promise<string[]>;
