/** A zip of these entries (deflated, sorted, fixed dates); `mode` is the unix mode, 0644 if absent. */
export function zipEntries(
    entries: Array<{ name: string; data: Uint8Array; mode?: number }>,
): Buffer;
/** A zip of folder `dir`, its files under `<prefix>/`. */
export function zipFolder(dir: string, prefix: string): Buffer;
