/* Options for `fs.rmSync` on a folder a program was run from: Windows keeps it busy for a moment
 * after the program exits, so removing it right away can fail with EPERM on a loaded runner
 * (#103). rmSync retries EBUSY, EMFILE, ENFILE, ENOTEMPTY and EPERM with these (about 2.5 s). The
 * same values as `REMOVE_AFTER_EXIT` in packages/sources' windows-kernel32.test.ts. */
export const REMOVE_AFTER_EXIT = { recursive: true, force: true, maxRetries: 10, retryDelay: 250 };
