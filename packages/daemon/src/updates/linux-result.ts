/*
 * How an update on Linux went: `~/.local/share/mabel/update/result.json`, which the updater writes and
 * the boxed-in Mabel only reads (docs/specs/linux-install.md, LINUXINSTALL-65). Its form is the sdk's
 * `LinuxResultSchema`, since Settings shows it.
 */
export const RESULT_FILE = 'result.json';
