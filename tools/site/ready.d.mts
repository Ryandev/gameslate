export function notReady(site: {
    release: string;
    version: string;
    readsEmulators: boolean;
    missingPictures: readonly string[];
}): string[];
