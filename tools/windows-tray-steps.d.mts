export const RESET_MENU_ID: number;
export const RESET_CAPTION: string;
export const RESET_TEXT: string;
export const RESET_DONE: string;
export function checkResetPairing(
    u: unknown,
    hwnd: bigint,
    log: string,
    waitFor: (what: string, check: () => unknown, ms?: number) => Promise<unknown>,
): Promise<void>;
export function checkExit(dir: string, koffiPath: string): void;
