import type { Browser, BrowserType } from 'playwright';

export const WEBKIT_SOCKET_ENV: 'MABEL_DEMO_WEBKIT_SOCKET';
export const WEBKIT_PATH_ENV: 'MABEL_DEMO_WEBKIT_PATH';
export function withoutOwnSignals<T extends Pick<BrowserType, 'launch' | 'connect'>>(
    engine: T,
): Pick<BrowserType, 'launch' | 'connect'>;
export function relayToSocket(socketPath: string): Promise<{ port: number; close(): void }>;
export function launchWebkit(
    webkit: Pick<BrowserType, 'launch' | 'connect'>,
    env?: NodeJS.ProcessEnv,
): Promise<Browser>;
