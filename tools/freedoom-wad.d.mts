export const FREEDOOM_URL: string;
export const FREEDOOM_SHA256: string;
export const FREEDOOM_FOLDER: string;
export function checkedFreedomZip(zip: Buffer, pinned?: string): Buffer;
export function freedoom1Wad(
    root: string,
    env?: Record<string, string | undefined>,
    fetchZip?: () => Promise<Buffer>,
    inject?: { pinned?: string; unzip?: (zipFile: string, entry: string) => Buffer },
): Promise<string>;
