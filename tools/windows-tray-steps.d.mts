export const RESTART_AFTER_MS: number;
export const RESET_MENU_ID: number;
export const RESET_CAPTION: string;
export const RESET_TEXT: string;
export const RESET_DONE: string;
export const RESET_FAILED_TEXT: string;
export const RESET_FAILED_LOGGED: string;
export function checkResetPairing(
    u: unknown,
    hwnd: bigint,
    log: string,
    waitFor: (what: string, check: () => unknown, ms?: number) => Promise<unknown>,
): Promise<void>;
export function checkResetPairingFails(
    u: unknown,
    hwnd: bigint,
    files: { log: string; home: string },
    waitFor: (what: string, check: () => unknown, ms?: number) => Promise<unknown>,
): Promise<void>;
export function checkExit(dir: string, koffiPath: string): void;
