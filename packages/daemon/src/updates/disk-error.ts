/* the errors that mean the disk refused a write: full, read-only, locked, not allowed */
const DISK_CODES = new Set(['ENOSPC', 'EROFS', 'EACCES', 'EPERM', 'EBUSY', 'EDQUOT', 'EIO']);

/** Whether `e` is the disk refusing a write. */
export function isDiskError(e: unknown): boolean {
    const code = e instanceof Error && 'code' in e ? e.code : undefined;
    return typeof code === 'string' && DISK_CODES.has(code);
}
